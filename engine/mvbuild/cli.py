from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path


def main() -> int:
    parser = argparse.ArgumentParser(description="Local MV analysis, planning and rendering prototype")
    commands = parser.add_subparsers(dest="command", required=True)
    demo = commands.add_parser("demo", help="Generate synthetic music and mixed-format demo media")
    demo.add_argument("directory", type=Path)
    for name in ("analyze", "build"):
        command = commands.add_parser(name, help="Analyze and plan" if name == "analyze" else "Analyze, plan and render")
        command.add_argument("project", type=Path)
        command.add_argument("--plan", type=Path, default=Path("output/plan.json"))
        if name == "build":
            command.add_argument("--output", type=Path, required=True)
            command.add_argument("--overwrite", action="store_true")
    renderer = commands.add_parser("render", help="Render an existing editable plan")
    renderer.add_argument("plan", type=Path)
    renderer.add_argument("--output", type=Path, required=True)
    renderer.add_argument("--overwrite", action="store_true")
    commands.add_parser("schema", help="Print JSON Schema for project configuration")
    commands.add_parser("presets", help="Print editable short-video, TV, square and WebM export presets")
    args = parser.parse_args()
    try:
        if args.command == "demo":
            from .demo import create_demo
            print(create_demo(args.directory))
        elif args.command == "schema":
            from .config import Project
            print(json.dumps(Project.model_json_schema(), ensure_ascii=False, indent=2))
        elif args.command == "presets":
            from .presets import PRESETS
            print(json.dumps({name: preset.model_dump() for name, preset in PRESETS.items()}, ensure_ascii=False, indent=2))
        else:
            from .config import load_project, save_json
            from .render import load_plan, render
            if args.command == "render":
                plan = load_plan(args.plan)
            else:
                from .pipeline import analyze
                project = load_project(args.project)
                protected = {args.project.resolve(), *(Path(item.path).resolve() for item in [*project.music, *project.media])}
                if args.plan.resolve() in protected:
                    raise ValueError("Plan output must not replace project configuration or source files")
                plan = analyze(project, args.plan.resolve())
                print(f"Plan: {args.plan.resolve()} | {len(plan['timeline'])} slots | {plan['duration']:.3f}s", flush=True)
                print(f"Target size estimate: {plan['size_estimate']['estimated_mib']:.2f} MiB", flush=True)
            if args.command in {"render", "build"}:
                result = render(plan, args.output, args.overwrite)
                save_json(args.output.with_suffix(args.output.suffix + ".report.json"), result)
                print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except (ValueError, OSError, RuntimeError, KeyError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Cancelled", file=sys.stderr)
        return 130
