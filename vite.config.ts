import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function resolveDevAllowedHosts(): string[] {
  const hosts = new Set<string>(['localhost', '127.0.0.1', '.run.app']);
  for (const raw of [process.env.APP_URL, ...(process.env.EDXSO_ALLOWED_ORIGINS ?? '').split(',')]) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw.trim());
      if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) {
        hosts.add(parsed.hostname.toLowerCase());
      }
    } catch {
      // Ignore invalid URL entries
    }
  }
  for (const entry of (process.env.EDXSO_DEV_ALLOWED_HOSTS ?? '').split(',')) {
    const cleaned = entry.trim().toLowerCase();
    if (cleaned && cleaned !== '*' && /^\.?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(cleaned)) {
      hosts.add(cleaned);
    }
  }
  return Array.from(hosts);
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Never ship transient AI Studio prompt paste attachments in production dist/
          const distAiStudioDir = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distAiStudioDir)) {
            fs.rmSync(distAiStudioDir, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Explicit trusted-host allowlist strictly for Vite development mode
      allowedHosts: resolveDevAllowedHosts(),
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
