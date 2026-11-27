/**
 * 宠物插件入口。新增插件只需在这里 register 一行，宿主代码不用再改。
 */
import './salary/salary.css';
import { petPlugins, mountPluginMenuTabs } from './registry';
import { pluginCtx } from './context';
import { salaryPlugin } from './salary';

petPlugins.register(salaryPlugin);

export { petPlugins, pluginCtx, mountPluginMenuTabs };
export type { PetPlugin, PluginContext, PluginMenuTab } from './types';
