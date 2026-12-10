"""把 plugins-presets/salary.json 的工资参数写回 KuroCat 配置。

官方版本覆盖安装时会把 settings.json 里的 plugins 字段清空，
升级完插件后跑一次这个脚本就能把参数恢复回去。

用法：python restore-salary.py   （应用需先退出，改完再启动）
"""
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PRESET = os.path.join(HERE, 'plugins-presets', 'salary.json')
SETTINGS = os.path.expandvars(r'%APPDATA%\kuro-cat-pet\settings.json')


def app_running() -> bool:
    try:
        out = subprocess.run(
            ['tasklist', '/FI', 'IMAGENAME eq KuroCat.exe', '/NH'],
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='ignore',  # 中文系统 tasklist 输出是 GBK，这里忽略解码失败即可
            timeout=10,
        ).stdout
        return 'KuroCat.exe' in out
    except Exception:
        return False


def main() -> int:
    if not os.path.exists(PRESET):
        print(f'预设不存在：{PRESET}')
        return 1
    if not os.path.exists(SETTINGS):
        print(f'配置文件不存在：{SETTINGS}（先启动一次 KuroCat）')
        return 1
    if app_running():
        print('KuroCat 正在运行，请先退出（托盘右键 → 退出），否则会被它内存里的旧配置覆盖。')
        return 2

    with open(PRESET, encoding='utf-8') as f:
        salary = json.load(f)
    with open(SETTINGS, encoding='utf-8-sig') as f:
        settings = json.load(f)

    plugins = settings.get('plugins') or {}
    if not isinstance(plugins, dict):
        plugins = {}
    plugins['salary'] = salary
    settings['plugins'] = plugins

    # 必须不带 BOM，Rust 的 serde_json 解析不了 BOM，会整份回落到默认值
    with open(SETTINGS, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(settings, f, ensure_ascii=False, indent=2)

    print(f'已写回 {len(salary)} 个字段到 plugins.salary')
    print(f'  月薪/日薪：{salary.get("amount")}（mode={salary.get("mode")}）')
    print(f'  班次：{salary.get("startTime")} - {salary.get("endTime")}')
    print(f'  发薪日：{salary.get("payDay")} 号')
    return 0


if __name__ == '__main__':
    sys.exit(main())
