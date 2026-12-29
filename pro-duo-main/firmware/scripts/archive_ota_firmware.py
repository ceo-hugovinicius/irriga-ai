"""
Hook automático de pós-compilação do PlatformIO (Irriga.ai Pro-Duo).
Sempre que `pio run` compila um firmware.bin, este script:
  1. Lê `#define FIRMWARE_VERSION "..."` em src/main.cpp
  2. Arquiva o binário em `pro-duo-main/ota-updates/v<VERSAO>/firmware-v<VERSAO>.bin`
  3. Gera `build-info.json` (data, tamanho, SHA-256) e atualiza `ota-updates/latest.json`
"""
Import("env")

import datetime
import hashlib
import json
import re
import shutil
from pathlib import Path


def _read_firmware_version(project_dir: Path) -> str:
    main_cpp = project_dir / "src" / "main.cpp"
    if main_cpp.exists():
        text = main_cpp.read_text(encoding="utf-8", errors="ignore")
        m = re.search(r'#define\s+FIRMWARE_VERSION\s+"([^"]+)"', text)
        if m:
            return m.group(1).strip()
    return "0.0.0"


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def archive_ota_firmware(source, target, env):
    bin_path = Path(str(target[0]))
    if not bin_path.exists():
        print(f"[OTA-ARCHIVE] Aviso: binário não encontrado em {bin_path}")
        return

    project_dir = Path(env.subst("$PROJECT_DIR"))
    version = _read_firmware_version(project_dir)
    tag = version if version.startswith("v") else f"v{version}"

    ota_root = project_dir.parent / "ota-updates"
    version_dir = ota_root / tag
    version_dir.mkdir(parents=True, exist_ok=True)

    dest_name = f"firmware-{tag}.bin"
    dest_bin = version_dir / dest_name
    shutil.copy2(bin_path, dest_bin)

    size_bytes = dest_bin.stat().st_size
    sha256_hex = _sha256_file(dest_bin)
    built_at = datetime.datetime.now().astimezone().isoformat(timespec="seconds")

    info = {
        "version": version,
        "tag": tag,
        "file": dest_name,
        "relative_path": f"{tag}/{dest_name}",
        "size_bytes": size_bytes,
        "sha256": sha256_hex,
        "board": env.subst("$BOARD"),
        "partitions": env.GetProjectOption("board_build.partitions", "min_spiffs.csv"),
        "built_at": built_at,
    }

    (version_dir / "build-info.json").write_text(
        json.dumps(info, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    (ota_root / "latest.json").write_text(
        json.dumps(info, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )

    print("==============================================================================")
    print(f"[OTA-ARCHIVE] Firmware {tag} salvo automaticamente para OTA!")
    print(f"  Arquivo : {dest_bin}")
    print(f"  Tamanho : {size_bytes:,} bytes ({size_bytes / 1024:.1f} KB)")
    print(f"  SHA-256 : {sha256_hex}")
    print("==============================================================================")


env.AddPostAction("$BUILD_DIR/${PROGNAME}.bin", archive_ota_firmware)
