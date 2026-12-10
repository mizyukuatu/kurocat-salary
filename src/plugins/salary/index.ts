import type { PetPlugin, PluginContext } from '../types';
import { DEFAULT_SALARY, type SalaryConfig } from './engine';
import { createSalaryCard, isHostFishing } from './card';
import { renderSalarySettings } from './settings';

const PLUGIN_ID = 'salary';

let cfg: SalaryConfig = { ...DEFAULT_SALARY };
let card: ReturnType<typeof createSalaryCard> | null = null;

async function loadConfig(ctx: PluginContext): Promise<SalaryConfig> {
  const stored = await ctx.getConfig<SalaryConfig>(PLUGIN_ID);
  return { ...DEFAULT_SALARY, ...(stored ?? {}) };
}

function ensureCard(ctx: PluginContext): void {
  if (card) return;
  card = createSalaryCard(ctx, {
    getConfig: () => cfg,
    savePos: (x, y) => {
      cfg = { ...cfg, cardX: x, cardY: y };
      void ctx.setConfig(PLUGIN_ID, cfg).catch((err) => {
        console.error('[salary] save card pos failed', err);
      });
    },
  });
}

export const salaryPlugin: PetPlugin = {
  id: PLUGIN_ID,

  async init(ctx) {
    cfg = await loadConfig(ctx);
    ensureCard(ctx);
  },

  onPetTap(ctx) {
    // 钓鱼中不响应双击：此时猫在水边、顶部有鱼竿控制栏，弹卡只会挡住它们
    if (isHostFishing()) return;

    ensureCard(ctx);

    // 已经开着就直接收起（再点一次猫等于"关掉"）
    if (card?.isOpen()) {
      card.hide();
      return;
    }
    if (!cfg.enabled) return;

    card?.show();
    // 菜单里可能刚改过参数，异步拉一次最新配置再重绘
    void loadConfig(ctx).then((latest) => {
      cfg = latest;
      card?.refresh();
    });
  },

  menuTab: {
    id: PLUGIN_ID,
    label: '💰 工资',
    render: renderSalarySettings,
  },
};
