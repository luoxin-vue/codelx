import { useState } from 'react';
import type { SkillConfig, TaskType } from '@shared/types';

interface Props {
  hasProvider: boolean;
  customSkills: SkillConfig[];
  onCreate: (workspace: string, taskType: TaskType, customSkillId?: string) => void;
  onOpenSettings: () => void;
}

const TASK_CARDS: Array<{ type: TaskType; icon: string; title: string; desc: string }> = [
  { type: 'feature', icon: '🧩', title: '开发需求', desc: '按现有约定实现新功能，先调研后编码' },
  { type: 'bugfix', icon: '🐞', title: '修复 Bug', desc: '复现 → 定位根因 → 最小修复 → 验证' },
  { type: 'ui', icon: '🎨', title: 'UI 样式', desc: '识别样式体系，截图前后对比验证' },
  { type: 'perf', icon: '⚡', title: '性能优化', desc: '先录 trace 测量，再优化，数字说话' },
  { type: 'general', icon: '💬', title: '通用任务', desc: '问答、代码阅读、综合任务' }
];

export default function HomeView({
  hasProvider,
  customSkills,
  onCreate,
  onOpenSettings
}: Props): JSX.Element {
  const [workspace, setWorkspace] = useState('');
  const [taskType, setTaskType] = useState<TaskType>('feature');
  const [customSkillId, setCustomSkillId] = useState<string | undefined>(undefined);

  const chooseWorkspace = async (): Promise<void> => {
    const dir = await window.codelx.chooseWorkspace();
    if (dir) setWorkspace(dir);
  };

  return (
    <div className="home">
      <div className="home-inner">
        <h1 className="home-title">
          <span className="logo-mark">◈</span> Codelx
        </h1>
        <p className="home-sub">专注前端的 IDE Agent — 开发需求 · 修复 Bug · UI 样式 · 性能优化</p>

        {!hasProvider && (
          <div className="banner">
            还没有配置模型。
            <button className="link-btn" onClick={onOpenSettings}>
              去设置 →
            </button>
          </div>
        )}

        <div className="form-row">
          <label className="form-label">项目目录</label>
          <div className="ws-picker">
            <input
              className="input"
              placeholder="选择你的前端项目根目录…"
              value={workspace}
              onChange={(e) => setWorkspace(e.target.value)}
            />
            <button className="btn btn-ghost" onClick={() => void chooseWorkspace()}>
              浏览…
            </button>
          </div>
        </div>

        <div className="form-row">
          <label className="form-label">任务类型（决定内置工作流剧本，自定义技能可在设置中添加）</label>
          <div className="task-cards">
            {TASK_CARDS.map((c) => (
              <button
                key={c.type}
                className={`task-card ${taskType === c.type && !customSkillId ? 'selected' : ''}`}
                onClick={() => {
                  setTaskType(c.type);
                  setCustomSkillId(undefined);
                }}
              >
                <div className="task-card-icon">{c.icon}</div>
                <div className="task-card-title">{c.title}</div>
                <div className="task-card-desc">{c.desc}</div>
              </button>
            ))}
            {customSkills.map((s) => (
              <button
                key={s.id}
                className={`task-card ${customSkillId === s.id ? 'selected' : ''}`}
                onClick={() => {
                  setTaskType('general');
                  setCustomSkillId(s.id);
                }}
              >
                <div className="task-card-icon">{s.icon || '🧠'}</div>
                <div className="task-card-title">{s.name}</div>
                <div className="task-card-desc">{s.description || '自定义技能'}</div>
              </button>
            ))}
          </div>
        </div>

        <button
          className="btn btn-primary btn-lg"
          disabled={!workspace}
          onClick={() => onCreate(workspace, taskType, customSkillId)}
        >
          开始会话
        </button>
      </div>
    </div>
  );
}
