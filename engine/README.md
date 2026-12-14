# MV 引擎

源码位于 mvbuild/，测试位于 tests/。从仓库根目录调用：

    node scripts/python.mjs -m mvbuild --help
    node scripts/python.mjs -m mvbuild demo examples/demo-new
    node scripts/python.mjs -m mvbuild build examples/demo-new/project.json --plan ../.tmp/example-plan.json --output ../.tmp/example.mp4
    npm run test:python

以上脚本以 engine/ 为工作目录，自动选择 .dev/python 内的 Python。新环境可先按根目录 README 安装依赖。原先生成的示例保存在 examples/demo/，内置界面示例在 app/public/demo/。

音乐的 start/end 表示源文件入点和出点；可选 offset 表示该片段在时间线上的开始秒数。旧项目省略 offset 时按顺序拼接。显式指定 offset 后，空白区间保持静音。
