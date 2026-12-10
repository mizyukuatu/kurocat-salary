import type { PetPlugin, PluginContext } from '../types';
import { DEFAULT_SALARY, type SalaryConfig } from './engine';
import { createSalaryCard, isHostFishing } from './card';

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

/**
 * 工资条：双击小猫显示 / 隐藏。
 *
 * 菜单里的「💰 工资」设置页已经下线（功能重复），改参数请去
 * 右键小猫 →「互动」→「互动技能」→「今日工资」里的「设置」页。
 */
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

    // 已经开着就直接收起（再双击小猫等于"关掉"）
    if (card?.isOpen()) {
      card.hide();
      return;
    }
    if (!cfg.enabled) return;

    card?.show();
    // 技能版里可能刚改过，这里只读自己的配置；异步拉一次保证是最新的
    void loadConfig(ctx).then((latest) => {
      cfg = latest;
      card?.refresh();
    });
  },
};
