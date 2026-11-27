import type { PetPlugin, PluginMenuTab } from './types';
import { pluginCtx } from './context';

const TAB_PREFIX = 'plugin:';

class PluginRegistry {
  private plugins: PetPlugin[] = [];
  private initialized = false;

  register(plugin: PetPlugin): void {
    if (this.plugins.some((p) => p.id === plugin.id)) {
      console.warn(`[plugins] duplicate plugin id ignored: ${plugin.id}`);
      return;
    }
    this.plugins.push(plugin);
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    for (const plugin of this.plugins) {
      try {
        await plugin.init?.(pluginCtx);
      } catch (err) {
        // 单个插件初始化失败不能拖垮宿主
        console.error(`[plugins] ${plugin.id} init failed`, err);
      }
    }
  }

  /** 轻拍小猫时调用。插件抛错只记录，不影响其它插件，也不打断猫的抚摸动画。 */
  handlePetTap(): void {
    for (const plugin of this.plugins) {
      if (!plugin.onPetTap) continue;
      try {
        plugin.onPetTap(pluginCtx);
      } catch (err) {
        console.error(`[plugins] ${plugin.id} onPetTap failed`, err);
      }
    }
  }

  menuTabs(): PluginMenuTab[] {
    return this.plugins.map((p) => p.menuTab).filter((tab): tab is PluginMenuTab => Boolean(tab));
  }

  static isPluginTab(value: string | undefined): boolean {
    return Boolean(value && value.startsWith(TAB_PREFIX));
  }
}

export const petPlugins = new PluginRegistry();

/**
 * 把插件的设置页挂进菜单窗口。
 * DOM 全部由脚本创建，menu.html 不需要预留占位节点，宿主更新时不用重新合 HTML。
 */
export function mountPluginMenuTabs(options: { tabBar: HTMLElement; tabBody: HTMLElement }): void {
  const tabs = petPlugins.menuTabs();
  if (tabs.length === 0) return;

  for (const tab of tabs) {
    const tabId = `${TAB_PREFIX}${tab.id}`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'menu-tab-btn plugin-tab-btn';
    btn.dataset.tab = tabId;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.textContent = tab.label;
    options.tabBar.appendChild(btn);

    const panel = document.createElement('div');
    panel.className = 'tab-panel hidden';
    panel.dataset.tabPanel = tabId;
    options.tabBody.appendChild(panel);

    void Promise.resolve()
      .then(() => tab.render(panel, pluginCtx))
      .catch((err) => console.error(`[plugins] ${tab.id} menu render failed`, err));
  }

  // tab 数量变化后重新分配宽度。宿主用 `.scheme-a-menu .menu-tabs.menu-tabs-3` 写死了 3 列，
  // 特异性比插件样式高，所以这里直接用内联样式覆盖。
  const count = options.tabBar.children.length;
  options.tabBar.style.gridTemplateColumns = `repeat(${count}, minmax(0, 1fr))`;
  if (count > 3) {
    options.tabBar.querySelectorAll<HTMLElement>('.menu-tab-btn').forEach((btn) => {
      btn.style.fontSize = '10px';
      btn.style.padding = '5px 1px';
      btn.style.letterSpacing = '-0.3px';
    });
  }
}
