import type { invoke as tauriInvoke } from '@tauri-apps/api/core';

/**
 * 插件运行上下文。插件只通过这些能力与宿主交互，
 * 不直接 import 主窗口/菜单窗口的内部状态，保证两边都能复用同一份插件代码。
 */
export interface PluginContext {
  /** 读取本插件在 settings.json 里 `plugins[id]` 的配置；没有则返回 null */
  getConfig<T>(pluginId: string): Promise<T | null>;
  /** 写回本插件配置（只影响 `plugins[id]`，不会动其它设置） */
  setConfig(pluginId: string, value: unknown): Promise<void>;
  /** 上报浮层占用的归一化矩形（0..1），宿主据此让该区域可接收鼠标；null = 收起 */
  setOverlayBounds(bounds: [number, number, number, number] | null): void;
  invoke: typeof tauriInvoke;
}

/** 插件在设置菜单里的一页 */
export interface PluginMenuTab {
  /** 唯一 id，最终 DOM 上是 data-tab="plugin:<id>" */
  id: string;
  /** tab 按钮文字（建议 ≤4 个汉字，菜单只有约 88px 宽） */
  label: string;
  /** 把设置界面渲染进 host（host 是已经建好的空 panel） */
  render(host: HTMLElement, ctx: PluginContext): void | Promise<void>;
}

export interface PetPlugin {
  id: string;
  /** 轻拍小猫时触发（位移 < 4px 且 < 220ms）。多个插件按注册顺序依次调用 */
  onPetTap?(ctx: PluginContext): void;
  /** 设置菜单里的一页；不需要设置的插件可以不提供 */
  menuTab?: PluginMenuTab;
  /** 插件初始化（主窗口和菜单窗口各调用一次） */
  init?(ctx: PluginContext): void | Promise<void>;
}
