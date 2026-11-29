# build/icon.png (1024) -> build/icon.icns with every size macOS asks for (Pillow).  python3 scripts/icns.py in.png out.icns
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGBA')
im.save(sys.argv[2], format='ICNS', sizes=[(16, 16), (32, 32), (64, 64), (128, 128), (256, 256), (512, 512), (1024, 1024)])
