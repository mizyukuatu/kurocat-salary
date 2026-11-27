import { invoke } from '@tauri-apps/api/core';
import type { PluginContext } from './types';

interface RawSettings {
  plugins?: Record<string, unknown>;
  [key: string]: unknown;
}

/** 读当前完整设置。插件配置只是其中一块，写回时需要带上其它字段。 */
async function readSettings(): Promise<RawSettings | null> {
  try {
    return await invoke<RawSettings>('get_settings');
  } catch (err) {
    console.error('[plugins] get_settings failed', err);
    return null;
  }
}

export const pluginCtx: PluginContext = {
  async getConfig<T>(pluginId: string): Promise<T | null> {
    const settings = await readSettings();
    const value = settings?.plugins?.[pluginId];
    return (value as T) ?? null;
  },

  async setConfig(pluginId: string, value: unknown): Promise<void> {
    const settings = await readSettings();
    if (!settings) return;
    const plugins = { ...(settings.plugins ?? {}), [pluginId]: value };
    // update_settings 接收完整 AppSettings，这里只改 plugins 这一项，其余原样带回
    await invoke('update_settings', { patch: { ...settings, plugins } });
  },

  setOverlayBounds(bounds) {
    void invoke('set_plugin_overlay_bounds', { bounds }).catch(() => {
      /* 老版本宿主没有这个命令时静默忽略 */
    });
  },

  invoke,
};
