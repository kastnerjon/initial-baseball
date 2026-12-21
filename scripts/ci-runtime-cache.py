"""Safely stage the existing canonical data artifact; never extract arbitrary paths."""
import pathlib
import re
import stat
import sys
import zipfile

DIRECTORIES = {
    "canonical-universe", "canonical-season-facts", "canonical-season-aggregates",
    "canonical-season-cards", "canonical-career-aggregates", "canonical-career-cards",
    "canonical-season-enrichment", "canonical-career-enrichment", "canonical-runtime-payload",
}
REQUIRED = {
    "canonical-universe/canonical-player-universe.json",
    "canonical-universe/canonical-player-redirects.json",
    "canonical-season-cards/season-cards.json",
    "canonical-career-cards/career-cards.json",
    "canonical-season-enrichment/season-enrichment.json",
    "canonical-career-enrichment/career-enrichment.json",
    "canonical-runtime-payload/player-index.json",
    "canonical-runtime-payload/legacy-redirects.json",
    "canonical-runtime-payload/reveal-shard-manifest.json",
}
MAX_BYTES = 512 * 1024 * 1024
MAX_ENTRIES = 5000

def stage_artifact(archive, destination):
    root = pathlib.Path(destination)
    root.mkdir(parents=True, exist_ok=False)
    seen = set()
    files = set()
    total = 0
    with zipfile.ZipFile(archive) as z:
        entries = z.infolist()
        if len(entries) > MAX_ENTRIES:
            raise ValueError("Too many canonical artifact entries")
        for entry in entries:
            # GitHub's existing artifact has reports/ as its least common
            # ancestor, so only these nine relative report directories are valid.
            name = entry.filename.rstrip("/")
            parts = name.split("/")
            if (not parts or parts[0] not in DIRECTORIES or
                any(not re.fullmatch(r"[A-Za-z0-9_.-]+", part) or part in (".", "..")
                    for part in parts) or name in seen):
                raise ValueError("Unexpected canonical artifact path")
            seen.add(name)
            mode = stat.S_IFMT(entry.external_attr >> 16)
            if entry.is_dir():
                if mode not in (0, stat.S_IFDIR):
                    raise ValueError("Unexpected directory type")
                (root / name).mkdir(parents=True, exist_ok=True)
                continue
            if (mode not in (0, stat.S_IFREG) or len(parts) < 2 or
                pathlib.PurePosixPath(name).suffix not in (".json", ".md", ".log", ".csv")):
                raise ValueError("Unexpected artifact file type")
            total += entry.file_size
            if total > MAX_BYTES:
                raise ValueError("Canonical artifact exceeds size bound")
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with z.open(entry) as source, target.open("xb") as output:
                remaining = entry.file_size
                while remaining:
                    chunk = source.read(min(remaining, 1024 * 1024))
                    if not chunk:
                        raise ValueError("Truncated canonical file")
                    output.write(chunk)
                    remaining -= len(chunk)
                if source.read(1):
                    raise ValueError("Oversized canonical file")
            files.add(name)
    if not REQUIRED.issubset(files) or {name.split("/")[0] for name in files} != DIRECTORIES:
        raise ValueError("Incomplete canonical artifact")
    if not any(name.startswith("canonical-runtime-payload/reveal-shards/") for name in files):
        raise ValueError("Missing canonical reveal shards")

if __name__ == "__main__":
    try:
        stage_artifact(sys.argv[1], sys.argv[2])
    except Exception:
        # Never emit report paths, archive content, or detailed exceptions.
        print("Canonical artifact rejected", file=sys.stderr)
        sys.exit(1)
