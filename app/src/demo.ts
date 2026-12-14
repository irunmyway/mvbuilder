import { emptyProject } from "./editor";
import type { AssetInfo, Document, Plan } from "./types";

export function browserDemo(): Document {
  const project = emptyProject();
  const scenes = [
    { id: "coast", path: "/demo/coast.svg", tags: ["海岸", "宁静"] },
    { id: "dunes", path: "/demo/dunes.svg", tags: ["沙丘", "落日"] },
    { id: "night", path: "/demo/night.svg", tags: ["城市", "夜色"] },
  ];
  project.music = [{ path: "/demo/pulse.wav", start: 0, end: 12 }];
  project.media = scenes.map((m) => ({ ...m, start: 0, end: null }));
  project.theme = "山海之间，跟随音乐出发";
  project.beats.manual_markers = [4, 8];
  project.export = { ...project.export, fps: 24 };
  const waveform = Array.from(
    { length: 260 },
    (_, i) =>
      0.15 +
      0.55 *
        Math.abs(Math.sin(i * 0.91)) *
        (0.4 + 0.6 * Math.abs(Math.sin(i * 0.09))),
  );
  const assets: AssetInfo[] = [
    {
      path: "/demo/pulse.wav",
      kind: "audio",
      duration: 12,
      width: 0,
      height: 0,
      waveform,
      preview: "/demo/pulse.wav",
    },
    ...scenes.map((m) => ({
      path: m.path,
      kind: "image" as const,
      duration: null,
      width: 900,
      height: 1200,
      thumbnail: m.path,
    })),
  ];
  const plan: Plan = {
    schema_version: 1,
    duration: 12,
    audio_duration: 12,
    timebase: { unit: "seconds", fps: 24, quantized_to_frames: true },
    music: [
      {
        path: "/demo/pulse.wav",
        source_start: 0,
        source_end: 12,
        offset: 0,
        duration: 12,
        bpm: 120,
        beat_confidence: 0.98,
        beats: Array.from({ length: 24 }, (_, i) => 0.25 + i * 0.5),
        energy: waveform.map((value, i) => ({
          time: (i / waveform.length) * 12,
          value,
        })),
        warning: null,
      },
    ],
    media: scenes.map((m, i) => ({
      ...m,
      kind: "image",
      width: 900,
      height: 1200,
      source_start: 0,
      source_end: null,
      duration: null,
      brightness: 0.3 + i * 0.2,
      saturation: 0.5,
      motion: 0,
      thumbnail: m.path,
    })),
    timeline: Array.from({ length: 6 }, (_, i) => ({
      index: i,
      start: i * 2,
      end: (i + 1) * 2,
      duration: 2,
      energy: 0.5,
      boundary: i % 2 === 0 ? "manual" : "automatic",
      media_id: scenes[i % 3].id,
      source_start: 0,
      score: 0.8,
      locked: i === 0,
      reason: "浏览器演示数据，可拖放、打点和调整转场",
      transition: { name: "fade", duration: 0.3 },
    })),
    ai: { enabled: false, status: "disabled" },
    export: project.export,
    warnings: ["当前为浏览器演示工程，分析结果为固定示例。"],
    size_estimate: { estimated_mib: 11.95 },
  };
  project.media.push({id:'motion',path:'/demo/motion.gif',start:0,end:null,tags:['GIF','律动']});
  assets.push({path:'/demo/motion.gif',kind:'gif',duration:1.6,width:360,height:640,thumbnail:'/demo/motion-poster.png'});
  plan.media.push({id:'motion',path:'/demo/motion.gif',kind:'gif',width:360,height:640,source_start:0,source_end:1.6,duration:1.6,brightness:.4,saturation:.6,motion:.7,thumbnail:'/demo/motion-poster.png',tags:['律动']});
  plan.timeline[2].media_id='motion';
  return {
    format: "frameflow",
    version: 1,
    name: "山海之间 · 演示工程",
    project,
    plan,
    assets,
  };
}
