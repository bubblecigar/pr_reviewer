#!/bin/bash

set -euo pipefail

echo "Republishing extension locally..."

echo "Compiling TypeScript..."
npm run compile

echo "Incrementing version..."
npm version patch --no-git-tag-version

VERSION=$(node -p "require('./package.json').version")
VSIX_FILE="planner-${VERSION}.vsix"

echo "New version: $VERSION"

echo "Cleaning old packages..."
rm -f ./*.vsix

echo "Packaging extension..."
npx @vscode/vsce package

echo "Installing ${VSIX_FILE}..."
code --install-extension "${VSIX_FILE}" --force

echo "Extension successfully republished."
echo "Installed: planner v${VERSION}"
