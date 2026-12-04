#!/bin/sh
# Run before each commit: gives the tabs a new version number so browsers load the newest files.
v=$(date +%Y%m%d%H%M)
sed -i -E "s/const BUILD=\"[0-9]+\"/const BUILD=\"$v\"/; s/runtime\.js\?v=[0-9]+/runtime.js?v=$v/" index.html
sed -i -E "s/(truck|recon)-app\.js\?v=[0-9]+/\1-app.js?v=$v/" truck.html recon.html
echo "version $v"
