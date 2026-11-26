#!/bin/sh
# 원작 탑의 CRT·LCD 모델을 처음부터 다시 만듭니다.
#   sh assets-src/build.sh            # Blender로 원본(assets-src/build/) → 매니페스트 → 앱용 모델(public/models/)
#   sh assets-src/build.sh web        # 앱용 모델만 다시(원본이 이미 있을 때, 약 1분 30초)
# Blender 5.3(BLENDER 환경 변수로 바꿀 수 있음)과 npm install이 끝난 저장소가 필요합니다. 자세한 것은 assets-src/README.md.
set -e
B=${BLENDER:-/opt/homebrew/bin/blender}
D=$(cd "$(dirname "$0")" && pwd)
OUT="$D/build"
STEPS=${*:-blender manifest web}
mkdir -p "$OUT"
for step in $STEPS; do
case $step in
blender)   # 약 9분(CRT 다섯 크기 약 6분 20초, LCD 약 3분)
  "$B" -b --factory-startup -P "$D/crt_family.py" -- --out "$OUT" --sizes 25,20,14,10,6
  "$B" -b --factory-startup -P "$D/lcd.py" -- --out "$OUT"
  # 7b 노이즈의 봇 「방울」(약 2분 30초, 밝은 색·검은 색 × LOD 두 단계. 앱은 밝은 색만 씀)
  "$B" -b --factory-startup -P "$D/bot_human.py" -- --out "$OUT"
  ;;
manifest)
  python3 "$D/manifest.py" "$OUT"
  ;;
web)
  node "$D/build-web.mjs"
  ;;
esac
done
