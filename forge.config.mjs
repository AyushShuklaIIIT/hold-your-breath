import fs from 'node:fs';
import path from 'node:path';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { MakerDeb } from '@electron-forge/maker-deb';
import { MakerRpm } from '@electron-forge/maker-rpm';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';

const RUNTIME_ROOT_DEPS = ['@smartspectra/node-sdk', 'koffi', 'protobufjs'];

function copyRuntimeDependencyClosure(buildPath, platform, arch) {
  const projectNodeModules = path.resolve(process.cwd(), 'node_modules');
  const targetNodeModules = path.join(buildPath, 'node_modules');

  const visited = new Set();
  const queue = [...RUNTIME_ROOT_DEPS];

  while (queue.length > 0) {
    const pkgName = queue.shift();
    if (!pkgName || visited.has(pkgName)) continue;

    // Skip TypeScript-only definition packages and ALL platform-specific native closures
    // (the active platform's native closure is bundled once via packagerConfig.extraResource).
    if (pkgName.startsWith('@types/') || pkgName === 'undici-types') {
      continue;
    }
    if (pkgName.startsWith('@smartspectra/node-sdk-')) {
      continue;
    }

    const srcDir = path.join(projectNodeModules, pkgName);
    const pkgJsonPath = path.join(srcDir, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) {
      continue;
    }

    visited.add(pkgName);
    const dstDir = path.join(targetNodeModules, pkgName);
    fs.mkdirSync(path.dirname(dstDir), { recursive: true });
    const targetKoffiDir = `${platform}_${arch}`;
    fs.cpSync(srcDir, dstDir, {
      recursive: true,
      dereference: true,
      filter:
        pkgName === 'koffi'
          ? (srcPath) => {
              const rel = path.relative(srcDir, srcPath).replaceAll('\\', '/');
              if (rel.startsWith('build/koffi/')) {
                const sub = rel.slice('build/koffi/'.length).split('/')[0];
                return sub === targetKoffiDir;
              }
              return true;
            }
          : undefined,
    });

    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const deps = Object.keys(pkgJson.dependencies || {});
    const optDeps = Object.keys(pkgJson.optionalDependencies || {});
    for (let i = 0; i < deps.length; i += 1) {
      queue.push(deps[i]);
    }
    for (let i = 0; i < optDeps.length; i += 1) {
      if (fs.existsSync(path.join(projectNodeModules, optDeps[i], 'package.json'))) {
        queue.push(optDeps[i]);
      }
    }
  }

  console.log(
    `[forge] Copied ${visited.size} runtime dependency packages for ${platform}-${arch}`,
  );
}

const config = {
  packagerConfig: {
    icon: './build/icon',
    // Ship the active platform's native closure once outside ASAR so Windows LoadLibraryExW
    // and C++ graph/model loaders read smartspectra_capi.dll, adjacent DLLs, and graph/ directly.
    extraResource: [
      `node_modules/@smartspectra/node-sdk-${process.platform}-${process.arch}`,
    ],
    // Keep koffi.node (and any other native modules) unpacked outside app.asar.
    asar: {
      unpack: '**/*.{node,dll,so,dylib}',
    },
    ignore: (filePath) => {
      if (!filePath) return false;
      const normalized = filePath.replaceAll('\\', '/');
      if (/^\/\.env(\..+)?$/i.test(normalized)) return true;
      if (normalized === '/package.json') return false;
      if (normalized === '/.vite' || normalized.startsWith('/.vite/')) {
        return false;
      }
      if (
        normalized === '/build' ||
        normalized === '/build/icon.ico' ||
        normalized === '/build/icon.png'
      ) {
        return false;
      }
      return true;
    },
  },
  rebuildConfig: {},
  hooks: {
    packageAfterCopy: async (
      _forgeConfig,
      buildPath,
      _electronVersion,
      platform,
      arch,
    ) => {
      copyRuntimeDependencyClosure(buildPath, platform, arch);
    },
  },
  makers: [
    new MakerSquirrel({
      setupIcon: './build/icon.ico',
    }),
    new MakerZIP({}, ['darwin']),
    new MakerRpm({}),
    new MakerDeb({}),
  ],
  plugins: [
    new VitePlugin({
      build: [
        {
          entry: 'src/main.js',
          config: 'vite.main.config.mjs',
          target: 'main',
        },
        {
          entry: 'src/preload.js',
          config: 'vite.preload.config.mjs',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.mjs',
        },
      ],
    }),
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
