import argparse
from pathlib import Path

DEFAULT_EXCLUDE_DIRS = {
    "node_modules", ".git", "dist", "build", "out", ".next", ".cache", "coverage"
}

def should_skip(path: Path, root: Path, exclude_dirs: set[str]) -> bool:
    # root 기준 상대경로의 파트들에 제외 디렉토리가 끼어 있으면 스킵
    try:
        rel_parts = path.relative_to(root).parts
    except ValueError:
        rel_parts = path.parts
    return any(part in exclude_dirs for part in rel_parts)

def merge_js_to_txt(
        input_dir: Path,
        output_file: Path,
        exclude_dirs: set[str],
        include_minified: bool,
) -> tuple[int, int]:
    js_files = []
    for p in input_dir.rglob("*.js"):
        if p.is_dir():
            continue
        if should_skip(p, input_dir, exclude_dirs):
            continue
        if not include_minified and p.name.endswith((".min.js", ".bundle.js")):
            continue
        js_files.append(p)

    js_files.sort(key=lambda x: str(x.relative_to(input_dir)).lower())

    written = 0
    skipped = 0

    output_file.parent.mkdir(parents=True, exist_ok=True)
    with output_file.open("w", encoding="utf-8", newline="\n") as out:
        for f in js_files:
            rel = f.relative_to(input_dir).as_posix()
            try:
                code = f.read_text(encoding="utf-8", errors="replace")
            except Exception:
                skipped += 1
                continue

            out.write(f"[{rel}]\n")
            out.write(code)
            if not code.endswith("\n"):
                out.write("\n")
            out.write("\n\n")  # 파일 간 구분
            written += 1

    return written, skipped

def parse_args():
    ap = argparse.ArgumentParser(
        description="Merge all .js files in a directory into one txt: [path] + code."
    )
    ap.add_argument("input_dir", help="JS 파일이 있는 폴더 경로")
    ap.add_argument(
        "-o", "--output",
        default="merged_js.txt",
        help="출력 txt 파일 경로 (기본: merged_js.txt)"
    )
    ap.add_argument(
        "--exclude-dirs",
        default=",".join(sorted(DEFAULT_EXCLUDE_DIRS)),
        help=f"제외할 디렉토리(콤마로 구분). 기본: {','.join(sorted(DEFAULT_EXCLUDE_DIRS))}"
    )
    ap.add_argument(
        "--include-minified",
        action="store_true",
        help="미니파이/번들 파일(.min.js, .bundle.js)도 포함"
    )
    return ap.parse_args()

def main():
    args = parse_args()
    input_dir = Path(args.input_dir).expanduser().resolve()
    output_file = Path(args.output).expanduser().resolve()

    exclude_dirs = {d.strip() for d in args.exclude_dirs.split(",") if d.strip()}

    if not input_dir.exists() or not input_dir.is_dir():
        raise SystemExit(f"input_dir가 폴더가 아닙니다: {input_dir}")

    written, skipped = merge_js_to_txt(
        input_dir=input_dir,
        output_file=output_file,
        exclude_dirs=exclude_dirs,
        include_minified=args.include_minified,
    )

    print(f"Done. merged: {written}, skipped: {skipped}")
    print(f"Output: {output_file}")

if __name__ == "__main__":
    main()