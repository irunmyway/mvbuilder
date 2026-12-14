use serde_json::{json, Value};
use std::{collections::HashMap, fs, io::{BufRead, BufReader, Write}, path::{Path, PathBuf}, process::{Child, Command, Stdio}, sync::{Arc, Mutex, atomic::{AtomicBool, Ordering}}, thread};
use tauri::{Emitter, Manager};

struct RunningJob { child: Arc<Mutex<Child>>, cancelled: Arc<AtomicBool> }
#[derive(Default)]
struct Jobs(Arc<Mutex<HashMap<String, RunningJob>>>);

fn hidden(command: &mut Command) {
    #[cfg(windows)] {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    #[cfg(unix)] {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }
}

fn worker_command(app: &tauri::AppHandle) -> Result<Command, String> {
    if cfg!(debug_assertions) {
        let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().parent().unwrap().to_path_buf();
        let python = std::env::var_os("MVBUILD_PYTHON").map(PathBuf::from).unwrap_or_else(|| root.join(if cfg!(windows) { ".dev/python/Scripts/python.exe" } else { ".dev/python/bin/python" }));
        if !python.is_file() { return Err("未找到分析环境，请按 README 安装 Python 依赖，或设置 MVBUILD_PYTHON".into()); }
        let mut cmd = Command::new(python);
        cmd.args(["-u", "-m", "mvbuild.desktop_worker"]).current_dir(root.join("engine"));
        cmd.env("PYTHONIOENCODING", "utf-8");
        return Ok(cmd);
    }
    let name = if cfg!(windows) { "mvbuild-worker.exe" } else { "mvbuild-worker" };
    let executable = std::env::current_exe().map_err(|e| e.to_string())?;
    let paths = [executable.parent().unwrap().join(name), app.path().resource_dir().map_err(|e| e.to_string())?.join(name)];
    let path = paths.into_iter().find(|p| p.is_file()).ok_or("缺少随应用打包的分析引擎。请使用包含 worker 的完整安装包。")?;
    let mut command = Command::new(path);
    command.env("PYTHONIOENCODING", "utf-8");
    Ok(command)
}

fn grant_value(app: &tauri::AppHandle, value: &Value) {
    match value {
        Value::Object(map) => for (key, child) in map {
            if matches!(key.as_str(), "path" | "thumbnail" | "preview") {
                if let Some(path) = child.as_str() { if Path::new(path).is_file() { let _ = app.asset_protocol_scope().allow_file(path); } }
            }
            grant_value(app, child);
        },
        Value::Array(values) => for child in values { grant_value(app, child); },
        _ => {}
    }
}

#[tauri::command]
fn environment(app: tauri::AppHandle) -> Value {
    match worker_command(&app) {
        Ok(_) => json!({"available": true, "platform": std::env::consts::OS, "mode": if cfg!(debug_assertions) { "development" } else { "bundled" }}),
        Err(error) => json!({"available": false, "platform": std::env::consts::OS, "error": error}),
    }
}

#[tauri::command]
fn start_job(app: tauri::AppHandle, state: tauri::State<Jobs>, mut request: Value) -> Result<String, String> {
    let kind = request.get("kind").and_then(Value::as_str).ok_or("缺少任务类型")?;
    if !["probe", "analyze", "render", "demo"].contains(&kind) { return Err("不支持的任务类型".into()); }
    let mut registry = state.0.lock().map_err(|e| e.to_string())?;
    if !registry.is_empty() { return Err("已有任务运行，请等待完成或取消后重试".into()); }
    let id = uuid::Uuid::new_v4().to_string();
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("jobs").join(&id);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    request["work_dir"] = json!(dir);
    let mut command = worker_command(&app)?;
    command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    hidden(&mut command);
    let mut child = command.spawn().map_err(|e| format!("启动分析引擎失败：{e}"))?;
    let stdout = child.stdout.take().ok_or("无法读取引擎输出")?;
    let stderr = child.stderr.take().ok_or("无法读取引擎日志")?;
    let input = format!("{}\n", request);
    if let Err(error) = child.stdin.take().ok_or("无法写入引擎请求")?.write_all(input.as_bytes()) {
        let _ = child.kill();
        return Err(error.to_string());
    }
    let child = Arc::new(Mutex::new(child));
    let cancelled = Arc::new(AtomicBool::new(false));
    registry.insert(id.clone(), RunningJob { child: child.clone(), cancelled: cancelled.clone() });
    drop(registry);
    let jobs = state.0.clone();
    let job_id = id.clone();
    let log_app = app.clone();
    let log_id = id.clone();
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let _ = log_app.emit("worker-event", json!({"id": log_id, "stage": "working", "message": line}));
        }
    });
    thread::spawn(move || {
        let mut terminal: Option<Value> = None;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Ok(mut event) = serde_json::from_str::<Value>(&line) {
                event["id"] = json!(job_id);
                if event["stage"] == "complete" || event["stage"] == "error" { terminal = Some(event); }
                else { let _ = app.emit("worker-event", event); }
            }
        }
        let status = child.lock().ok().and_then(|mut c| c.wait().ok());
        if let Ok(mut registry) = jobs.lock() { registry.remove(&job_id); }
        let event = if cancelled.load(Ordering::Relaxed) {
            json!({"id": job_id, "stage": "cancelled", "message": "任务已取消"})
        } else if let Some(mut event) = terminal {
            if event["stage"] == "complete" && !status.is_some_and(|s| s.success()) {
                event = json!({"id": job_id, "stage": "error", "error": "分析引擎异常退出", "message": "分析引擎异常退出"});
            }
            grant_value(&app, &event);
            event
        } else { json!({"id": job_id, "stage": "error", "error": "分析引擎未返回结果，请检查依赖或查看任务日志", "message": "分析引擎异常退出"}) };
        let _ = app.emit("worker-event", event);
    });
    Ok(id)
}

fn stop_job(job: &RunningJob) {
    job.cancelled.store(true, Ordering::Relaxed);
    if let Ok(mut child) = job.child.lock() {
        #[cfg(windows)] {
            let mut killer = Command::new("taskkill");
            killer.args(["/PID", &child.id().to_string(), "/T", "/F"]);
            hidden(&mut killer);
            let _ = killer.output();
        }
        #[cfg(unix)] unsafe { libc::kill(-(child.id() as i32), libc::SIGTERM); }
        let _ = child.kill();
    }
}

#[tauri::command]
fn cancel_job(state: tauri::State<Jobs>, id: String) -> Result<(), String> {
    let registry = state.0.lock().map_err(|e| e.to_string())?;
    if let Some(job) = registry.get(&id) { stop_job(job); }
    Ok(())
}

#[tauri::command]
fn load_document(app: tauri::AppHandle, path: String) -> Result<Value, String> {
    let metadata = fs::metadata(&path).map_err(|e| e.to_string())?;
    if metadata.len() > 30_000_000 { return Err("项目文件超过 30 MB 限制".into()); }
    let mut value: Value = serde_json::from_slice(&fs::read(&path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    if value["format"] != "frameflow" || value["version"] != 1 || !value["project"].is_object() { return Err("请选择 FrameFlow 保存的 .frameflow.json 项目".into()); }
    for key in ["music", "media", "overrides"] {
        if !value["project"][key].is_array() { return Err(format!("项目字段 {key} 无效")); }
    }
    if !value["assets"].is_array() || !value["name"].is_string() || !value["project"]["beats"].is_object() || !value["project"]["export"].is_object() || !value["project"]["ai"].is_object() {
        return Err("项目结构不完整".into());
    }
    if !value["plan"].is_null() {
        for key in ["music", "media", "timeline"] {
            if !value["plan"][key].is_array() { return Err(format!("时间线字段 {key} 无效")); }
        }
    }
    grant_value(&app, &value);
    value["file_path"] = json!(path);
    Ok(value)
}

#[tauri::command]
fn restore_document_assets(app: tauri::AppHandle, document: Value) -> Result<(), String> {
    if document["format"] != "frameflow" || document["version"] != 1 {
        return Err("项目格式无效".into());
    }
    grant_value(&app, &document);
    Ok(())
}

#[tauri::command]
fn save_document(path: String, document: Value) -> Result<(), String> {
    if document["format"] != "frameflow" || document["version"] != 1 { return Err("项目格式无效".into()); }
    let destination = Path::new(&path);
    if destination.extension().and_then(|s| s.to_str()) != Some("json") { return Err("项目文件必须使用 .json 扩展名".into()); }
    for key in ["music", "media"] {
        if let Some(items) = document["project"][key].as_array() {
            for item in items { if item["path"].as_str().is_some_and(|p| Path::new(p) == destination) { return Err("不能覆盖素材文件".into()); } }
        }
    }
    let parent = destination.parent().ok_or("保存目录无效")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut temp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    serde_json::to_writer_pretty(&mut temp, &document).map_err(|e| e.to_string())?;
    temp.as_file().sync_all().map_err(|e| e.to_string())?;
    temp.persist(destination).map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(Jobs::default())
        .invoke_handler(tauri::generate_handler![environment, start_job, cancel_job, load_document, save_document, restore_document_assets])
        .build(tauri::generate_context!()).expect("failed to start FrameFlow");
    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            let state = handle.state::<Jobs>();
            if let Ok(registry) = state.0.lock() { for job in registry.values() { stop_job(job); } };
        }
    });
}
