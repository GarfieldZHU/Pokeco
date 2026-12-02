#!/usr/bin/env python3
"""Vendor the CSV tree and license from a pinned PokéAPI commit."""

import argparse
import hashlib
import http.client
import json
import re
import shutil
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path


SOURCE = "https://github.com/PokeAPI/pokeapi"
BRANCH = "master"
API = "https://api.github.com/repos/PokeAPI/pokeapi"
DATASET = Path(__file__).resolve().parents[2] / "data" / "pokeapi"
REQUIRED_FILES = ("LICENSE.md", "csv/pokemon.csv", "csv/pokemon_species.csv", "csv/types.csv")
BLOCK_SIZE = 1024 * 1024


def commit_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9a-fA-F]{40}", value):
        raise ValueError("expected a 40-character upstream Git commit ID")
    return value.lower()


def download(url, path):
    request = urllib.request.Request(url, headers={"User-Agent": "Pokeco-data-sync"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=60) as response, path.open("wb") as output:
                shutil.copyfileobj(response, output, BLOCK_SIZE)
                length = response.headers.get("Content-Length")
                if length is not None and output.tell() != int(length):
                    raise ConnectionError("download ended before the declared content length")
            return
        except urllib.error.HTTPError as error:
            rate_limited = error.code == 403 and error.headers.get("Retry-After")
            retryable = rate_limited or error.code in (408, 429) or 500 <= error.code < 600
            if attempt == 3 or not retryable:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError, http.client.HTTPException):
            if attempt == 3:
                raise
        delay = 2 ** (attempt + 1)
        print(f"Download failed. Retrying in {delay}s.", file=sys.stderr)
        time.sleep(delay)


def source_archive(work, source_dir, source_archive_path, requested_commit):
    if source_archive_path is not None:
        return source_archive_path.resolve(strict=True), requested_commit
    archive = work / "source.tar"
    if source_dir is None:
        commit = requested_commit
        if commit is None:
            response = work / "ref.json"
            download(f"{API}/git/ref/heads/{BRANCH}", response)
            ref = json.loads(response.read_text(encoding="utf-8"))
            commit = commit_id(ref.get("object", {}).get("sha"))
        download(f"https://codeload.github.com/PokeAPI/pokeapi/tar.gz/{commit}", archive)
        return archive, commit

    source_dir = source_dir.resolve(strict=True)
    git = ["git", "-C", str(source_dir)]
    top = subprocess.check_output([*git, "rev-parse", "--show-toplevel"], text=True).strip()
    if Path(top).resolve() != source_dir:
        raise ValueError("--source-dir must be the root of an upstream Git checkout")
    ref = requested_commit or "HEAD"
    commit = commit_id(subprocess.check_output([*git, "rev-parse", f"{ref}^{{commit}}"], text=True).strip())
    subprocess.run(
        [*git, "archive", f"--prefix=pokeapi-{commit}/", "-o", str(archive), commit, "data/v2/csv", "LICENSE.md"],
        check=True,
    )
    return archive, commit


def snapshot_path(name, commit, destination):
    root = f"pokeapi-{commit}/"
    csv_root = root + "data/v2/csv"
    name = name.removesuffix("/")
    if name == root + "LICENSE.md":
        return destination / "LICENSE.md"
    if name == csv_root:
        return destination / "csv"
    if not name.startswith(csv_root + "/"):
        return None
    parts = name.removeprefix(csv_root + "/").split("/")
    if any(part in ("", ".", "..") or "\\" in part or ":" in part for part in parts):
        raise ValueError(f"unsafe snapshot path {name!r}")
    return destination.joinpath("csv", *parts)


def write_snapshot_file(input_file, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as output:
        shutil.copyfileobj(input_file, output, BLOCK_SIZE)


def unpack_snapshot(archive, commit, destination):
    if zipfile.is_zipfile(archive):
        with zipfile.ZipFile(archive) as source:
            for member in source.infolist():
                path = snapshot_path(member.filename, commit, destination)
                if path is None:
                    continue
                file_type = stat.S_IFMT(member.external_attr >> 16)
                if member.is_dir() and file_type in (0, stat.S_IFDIR) and path != destination / "LICENSE.md":
                    continue
                if member.is_dir() or file_type not in (0, stat.S_IFREG):
                    raise ValueError(f"expected a regular snapshot file at {member.filename!r}")
                with source.open(member) as input_file:
                    write_snapshot_file(input_file, path)
        return

    with tarfile.open(archive, "r|*") as source:
        for member in source:
            path = snapshot_path(member.name, commit, destination)
            if path is None or (member.isdir() and path != destination / "LICENSE.md"):
                continue
            if not member.isreg():
                raise ValueError(f"expected a regular snapshot file at {member.name!r}")
            with source.extractfile(member) as input_file:
                write_snapshot_file(input_file, path)


def inventory(directory):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError(f"snapshot directory is missing or invalid at {directory}")
    files = {}
    for path in sorted(directory.rglob("*")):
        relative = path.relative_to(directory).as_posix()
        if path.is_symlink():
            raise ValueError(f"unexpected symbolic link in snapshot at {relative}")
        in_csv_tree = relative == "csv" or relative.startswith("csv/")
        if path.is_dir() and in_csv_tree:
            continue
        if not path.is_file() or (relative != "LICENSE.md" and relative != "manifest.json" and not in_csv_tree):
            raise ValueError(f"unexpected snapshot entry at {relative}")
        if relative == "manifest.json":
            continue
        checksum = hashlib.sha256()
        size = 0
        with path.open("rb") as input_file:
            for block in iter(lambda: input_file.read(BLOCK_SIZE), b""):
                checksum.update(block)
                size += len(block)
        files[relative] = {"bytes": size, "sha256": checksum.hexdigest()}
    for relative in REQUIRED_FILES:
        if relative not in files or not files[relative]["bytes"]:
            raise ValueError(f"required snapshot file is missing or empty at {relative}")
    return files


def manifest_text(commit, files):
    return json.dumps(
        {"source_repository": SOURCE, "source_branch": BRANCH, "source_commit": commit, "files": files},
        indent=2,
        sort_keys=True,
    ) + "\n"


def verify_snapshot(directory):
    files = inventory(directory)
    manifest = (directory / "manifest.json").read_bytes().decode("utf-8")
    commit = commit_id(json.loads(manifest).get("source_commit"))
    if manifest != manifest_text(commit, files):
        raise ValueError(f"manifest and snapshot contents differ at {directory}")
    return commit, files


def install_snapshot(snapshot, destination):
    if not destination.exists():
        snapshot.rename(destination)
        return

    backup_dir = Path(tempfile.mkdtemp(prefix=".pokeapi-previous-", dir=destination.parent))
    backup = backup_dir / destination.name
    try:
        destination.rename(backup)
        try:
            snapshot.rename(destination)
        except BaseException:
            backup.rename(destination)
            raise
    finally:
        # Keep the previous snapshot available if restoring it fails.
        if not backup.exists():
            backup_dir.rmdir()
    shutil.rmtree(backup_dir)


def restore_snapshot(args):
    manifest_path = DATASET / "manifest.json"
    manifest = manifest_path.read_bytes()
    commit = commit_id(json.loads(manifest).get("source_commit"))
    with tempfile.TemporaryDirectory(prefix="pokeapi-restore-", dir=DATASET.parent) as temp:
        work = Path(temp)
        archive, _ = source_archive(work, args.source_dir, args.source_archive, commit)
        snapshot = work / "snapshot"
        unpack_snapshot(archive, commit, snapshot)
        files = inventory(snapshot)
        if manifest != manifest_text(commit, files).encode("utf-8"):
            raise ValueError(f"download does not match the locked snapshot at {manifest_path}")
        if manifest_path.read_bytes() != manifest:
            raise ValueError("manifest changed while the snapshot was being restored")
        (snapshot / "manifest.json").write_bytes(manifest)
        install_snapshot(snapshot, DATASET)
    print(f"Restored {len(files)} snapshot files from {commit}.")


def sync(args):
    if args.restore:
        if (DATASET / "csv").exists():
            verify_snapshot(DATASET)
        else:
            restore_snapshot(args)
        return
    installed_commit, installed_files = None, None
    if args.check or DATASET.exists() or DATASET.is_symlink():
        installed_commit, installed_files = verify_snapshot(DATASET)
    if args.check and not (args.source_dir or args.source_archive or args.source_commit):
        print(f"Verified {len(installed_files)} snapshot files from {installed_commit}.")
        return

    if not args.check:
        DATASET.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="pokeapi-sync-", dir=None if args.check else DATASET.parent) as temp:
        work = Path(temp)
        archive, commit = source_archive(work, args.source_dir, args.source_archive, args.source_commit)
        snapshot = work / "snapshot"
        unpack_snapshot(archive, commit, snapshot)
        files = inventory(snapshot)
        if files == installed_files:
            print(f"Verified {len(files)} snapshot files. Content matches upstream commit {commit}.")
            return
        if args.check:
            raise ValueError(f"installed snapshot differs from upstream commit {commit}")
        (snapshot / "manifest.json").write_bytes(manifest_text(commit, files).encode("utf-8"))
        current = verify_snapshot(DATASET) if DATASET.exists() or DATASET.is_symlink() else (None, None)
        if current != (installed_commit, installed_files):
            raise ValueError("installed snapshot changed while the update was being prepared")
        install_snapshot(snapshot, DATASET)
        print(f"Installed {len(files)} snapshot files from {commit}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group()
    source.add_argument("--source-dir", type=Path, help="read committed files from an upstream Git checkout")
    source.add_argument("--source-archive", type=Path, help="read a GitHub ZIP or tar archive with --source-commit")
    parser.add_argument("--source-commit", type=commit_id, help="use a specific 40-character upstream commit ID")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="verify the installed snapshot, offline by default")
    mode.add_argument("--restore", action="store_true", help="restore missing CSVs using the committed manifest")
    args = parser.parse_args()
    if args.restore and args.source_commit is not None:
        parser.error("--restore reads the commit from the manifest")
    if args.source_archive is not None and args.source_commit is None and not args.restore:
        parser.error("--source-archive requires --source-commit")
    try:
        sync(args)
    except (
        OSError,
        ValueError,
        AttributeError,
        subprocess.CalledProcessError,
        tarfile.TarError,
        zipfile.BadZipFile,
        http.client.HTTPException,
    ) as error:
        parser.exit(1, f"{parser.prog}: {error}\n")


if __name__ == "__main__":
    main()
