import { useState, type Dispatch, type SetStateAction } from 'react';
import type { McpServerConfig, PermissionMode, ProviderConfig, Settings, SkillConfig } from '@shared/types';

interface Props {
  settings: Settings;
  onClose: () => void;
  onSave: (next: Settings) => Promise<void>;
}

/** Popular MCP servers offered as one-click presets. */
const MCP_PRESETS: Array<{ name: string; command: string; desc: string }> = [
  {
    name: 'Playwright',
    command: 'npx -y @playwright/mcp@latest',
    desc: '跨浏览器自动化（微软官方）'
  },
  {
    name: 'Context7',
    command: 'npx -y @upstash/context7-mcp',
    desc: '实时拉取最新框架/库文档'
  },
  {
    name: 'Fetch',
    command: 'npx -y @kazuph/mcp-fetch',
    desc: '抓取网页内容供模型阅读'
  },
  {
    name: 'Figma',
    command: 'npx -y figma-developer-mcp --stdio',
    desc: '读取 Figma 设计稿（需配置 token）'
  }
];

const MCP_MARKETS: Array<{ name: string; url: string }> = [
  { name: 'mcp.so', url: 'https://mcp.so' },
  { name: 'Smithery', url: 'https://smithery.ai' },
  { name: 'MCP Market', url: 'https://mcpmarket.com' },
  { name: '官方 Registry', url: 'https://github.com/modelcontextprotocol/servers' }
];

const PERMISSION_OPTIONS: Array<{ value: PermissionMode; label: string; desc: string }> = [
  { value: 'readonly', label: '只读', desc: '只允许读文件 / 搜索，拒绝一切修改' },
  { value: 'approve', label: '需要确认', desc: '写文件 / 执行命令前弹出确认（推荐）' },
  { value: 'auto', label: '全自动', desc: '所有工具自动执行，适合可信任务' }
];

export default function SettingsModal({ settings, onClose, onSave }: Props): JSX.Element {
  const [draft, setDraft] = useState<Settings>(() => structuredClone(settings));
  const [probing, setProbing] = useState<string | null>(null);
  const [probeMsg, setProbeMsg] = useState<Record<string, string>>({});

  const update = (patch: Partial<Settings>): void => setDraft((d) => ({ ...d, ...patch }));

  const updateProvider = (id: string, patch: Partial<ProviderConfig>): void => {
    setDraft((d) => ({
      ...d,
      providers: d.providers.map((p) => (p.id === id ? { ...p, ...patch } : p))
    }));
  };

  const addProvider = (): void => {
    const id = `p-${Date.now()}`;
    setDraft((d) => ({
      ...d,
      providers: [
        ...d.providers,
        { id, name: '新提供商', protocol: 'auto', baseUrl: '', apiKey: '', model: '' }
      ],
      activeProviderId: d.activeProviderId || id
    }));
  };

  const removeProvider = (id: string): void => {
    setDraft((d) => {
      const providers = d.providers.filter((p) => p.id !== id);
      return {
        ...d,
        providers,
        activeProviderId:
          d.activeProviderId === id ? (providers[0]?.id ?? '') : d.activeProviderId
      };
    });
  };

  const probe = async (p: ProviderConfig): Promise<void> => {
    setProbing(p.id);
    setProbeMsg((m) => ({ ...m, [p.id]: '' }));
    try {
      const result = await window.codelx.probeProvider(p);
      if (result.ok) {
        updateProvider(p.id, {
          resolvedProtocol: result.protocol,
          models: result.models,
          model: p.model || result.models?.[0] || ''
        });
        setProbeMsg((m) => ({
          ...m,
          [p.id]: `✓ ${result.protocol} 协议 · ${result.models?.length ?? 0} 个模型`
        }));
      } else {
        setProbeMsg((m) => ({ ...m, [p.id]: `✕ ${result.error ?? '连接失败'}` }));
      }
    } finally {
      setProbing(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <h2>设置</h2>
          <button className="icon-btn" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="modal-body">
          <section className="settings-section">
            <h3>模型提供商</h3>
            <p className="hint">
              支持 Anthropic / OpenAI 协议及一切兼容服务（DeepSeek、Kimi、Ollama、LM Studio、vLLM…）。
              填好地址和 Key 后点「检测」自动识别协议并拉取模型列表。
            </p>
            {draft.providers.map((p) => (
              <div key={p.id} className={`provider-card ${draft.activeProviderId === p.id ? 'active' : ''}`}>
                <div className="provider-row">
                  <label className="radio">
                    <input
                      type="radio"
                      name="active-provider"
                      checked={draft.activeProviderId === p.id}
                      onChange={() => update({ activeProviderId: p.id })}
                    />
                    启用
                  </label>
                  <input
                    className="input input-sm"
                    placeholder="名称"
                    value={p.name}
                    onChange={(e) => updateProvider(p.id, { name: e.target.value })}
                  />
                  <select
                    className="input input-sm"
                    value={p.protocol}
                    onChange={(e) =>
                      updateProvider(p.id, {
                        protocol: e.target.value as ProviderConfig['protocol'],
                        resolvedProtocol: undefined
                      })
                    }
                  >
                    <option value="auto">自动识别</option>
                    <option value="anthropic">Anthropic</option>
                    <option value="openai">OpenAI 兼容</option>
                  </select>
                  <button className="icon-btn" title="删除" onClick={() => removeProvider(p.id)}>
                    🗑
                  </button>
                </div>
                <div className="provider-row">
                  <input
                    className="input"
                    placeholder="Base URL，如 https://api.deepseek.com 或 http://localhost:11434/v1"
                    value={p.baseUrl}
                    onChange={(e) =>
                      updateProvider(p.id, { baseUrl: e.target.value, resolvedProtocol: undefined })
                    }
                  />
                </div>
                <div className="provider-row">
                  <input
                    className="input"
                    type="password"
                    placeholder="API Key（本地模型可留空）"
                    value={p.apiKey}
                    onChange={(e) => updateProvider(p.id, { apiKey: e.target.value })}
                  />
                </div>
                <div className="provider-row">
                  {p.models && p.models.length > 0 ? (
                    <select
                      className="input"
                      value={p.model}
                      onChange={(e) => updateProvider(p.id, { model: e.target.value })}
                    >
                      <option value="">选择模型…</option>
                      {p.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="input"
                      placeholder="模型 ID（或点检测自动获取）"
                      value={p.model}
                      onChange={(e) => updateProvider(p.id, { model: e.target.value })}
                    />
                  )}
                  <button
                    className="btn btn-ghost"
                    disabled={probing === p.id || !p.baseUrl}
                    onClick={() => void probe(p)}
                  >
                    {probing === p.id ? '检测中…' : '检测'}
                  </button>
                </div>
                {probeMsg[p.id] && <div className="probe-msg">{probeMsg[p.id]}</div>}
              </div>
            ))}
            <button className="btn btn-ghost" onClick={addProvider}>
              ＋ 添加提供商
            </button>
          </section>

          <section className="settings-section">
            <h3>权限模式</h3>
            <div className="permission-options">
              {PERMISSION_OPTIONS.map((opt) => (
                <label key={opt.value} className={`permission-card ${draft.permissionMode === opt.value ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="permission"
                    checked={draft.permissionMode === opt.value}
                    onChange={() => update({ permissionMode: opt.value })}
                  />
                  <span className="permission-label">{opt.label}</span>
                  <span className="permission-desc">{opt.desc}</span>
                </label>
              ))}
            </div>
          </section>

          <section className="settings-section">
            <h3>浏览器控制</h3>
            <label className="switch-row">
              <input
                type="checkbox"
                checked={draft.browserEnabled}
                onChange={(e) => update({ browserEnabled: e.target.checked })}
              />
              启用 Chrome DevTools（截图 / 控制台 / 性能 trace，需要本机已安装 Chrome 和 Node.js）
            </label>
          </section>

          <McpSection draft={draft} setDraft={setDraft} />
          <SkillsSection draft={draft} setDraft={setDraft} />

          <section className="settings-section">
            <h3>数据与隐私</h3>
            <p className="hint">
              所有配置、会话记录和运行日志只保存在本机数据目录，不上传任何服务器；
              唯一的对外流量是发往你自己配置的模型 API。API Key 加密存储（系统密钥库）。
              日志只记录事件元数据（工具名 / 状态 / token 数），不记录代码内容与对话正文。
            </p>
            <button className="btn btn-ghost" onClick={() => void window.codelx.openDataDir()}>
              📂 打开本机数据目录
            </button>
          </section>

          <section className="settings-section">
            <h3>高级</h3>
            <div className="adv-grid">
              <label>
                单次任务最大轮数
                <input
                  className="input input-sm"
                  type="number"
                  min={4}
                  max={200}
                  value={draft.maxTurns}
                  onChange={(e) => update({ maxTurns: Number(e.target.value) || 40 })}
                />
              </label>
              <label>
                单轮最大输出 tokens
                <input
                  className="input input-sm"
                  type="number"
                  min={1024}
                  max={64000}
                  value={draft.maxOutputTokens}
                  onChange={(e) => update({ maxOutputTokens: Number(e.target.value) || 8192 })}
                />
              </label>
              <label>
                上下文预算 tokens（超过 70% 自动压缩）
                <input
                  className="input input-sm"
                  type="number"
                  min={16000}
                  max={1000000}
                  value={draft.contextLimit}
                  onChange={(e) => update({ contextLimit: Number(e.target.value) || 128000 })}
                />
              </label>
            </div>
          </section>
        </div>

        <footer className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>
            取消
          </button>
          <button
            className="btn btn-primary"
            onClick={() => {
              void onSave(draft).then(onClose);
            }}
          >
            保存
          </button>
        </footer>
      </div>
    </div>
  );
}

interface SectionProps {
  draft: Settings;
  setDraft: Dispatch<SetStateAction<Settings>>;
}

function McpSection({ draft, setDraft }: SectionProps): JSX.Element {
  const updateServer = (id: string, patch: Partial<McpServerConfig>): void => {
    setDraft((d) => ({
      ...d,
      mcpServers: d.mcpServers.map((s) => (s.id === id ? { ...s, ...patch } : s))
    }));
  };

  const addServer = (preset?: { name: string; command: string }): void => {
    setDraft((d) => ({
      ...d,
      mcpServers: [
        ...d.mcpServers,
        {
          id: `m-${Date.now()}`,
          name: preset?.name ?? '新服务器',
          command: preset?.command ?? '',
          enabled: true
        }
      ]
    }));
  };

  const removeServer = (id: string): void => {
    setDraft((d) => ({ ...d, mcpServers: d.mcpServers.filter((s) => s.id !== id) }));
  };

  return (
    <section className="settings-section">
      <h3>MCP 服务器</h3>
      <p className="hint">
        添加任意 stdio MCP 服务器扩展 Agent 能力，工具自动并入工具集。
        注意：MCP 工具不经过写入审批，只添加可信来源。逛逛工具市场：
        {MCP_MARKETS.map((m) => (
          <button key={m.url} className="link-btn" onClick={() => window.open(m.url)}>
            {m.name}
          </button>
        ))}
      </p>
      {draft.mcpServers.map((s) => (
        <div key={s.id} className="provider-card">
          <div className="provider-row">
            <label className="radio">
              <input
                type="checkbox"
                checked={s.enabled}
                onChange={(e) => updateServer(s.id, { enabled: e.target.checked })}
              />
              启用
            </label>
            <input
              className="input input-sm"
              placeholder="名称"
              value={s.name}
              onChange={(e) => updateServer(s.id, { name: e.target.value })}
            />
            <button className="icon-btn" title="删除" onClick={() => removeServer(s.id)}>
              🗑
            </button>
          </div>
          <div className="provider-row">
            <input
              className="input mono"
              placeholder="启动命令，如 npx -y @playwright/mcp@latest"
              value={s.command}
              onChange={(e) => updateServer(s.id, { command: e.target.value })}
            />
          </div>
        </div>
      ))}
      <div className="preset-row">
        <button className="btn btn-ghost" onClick={() => addServer()}>
          ＋ 添加服务器
        </button>
        {MCP_PRESETS.map((p) => (
          <button
            key={p.name}
            className="btn btn-ghost btn-preset"
            title={`${p.desc}\n${p.command}`}
            onClick={() => addServer(p)}
          >
            ＋ {p.name}
          </button>
        ))}
      </div>
    </section>
  );
}

function SkillsSection({ draft, setDraft }: SectionProps): JSX.Element {
  const updateSkill = (id: string, patch: Partial<SkillConfig>): void => {
    setDraft((d) => ({
      ...d,
      skills: d.skills.map((s) => (s.id === id ? { ...s, ...patch } : s))
    }));
  };

  const addSkill = (): void => {
    setDraft((d) => ({
      ...d,
      skills: [
        ...d.skills,
        {
          id: `s-${Date.now()}`,
          name: '新技能',
          icon: '🧠',
          description: '',
          content: '## 工作流\n\n1. \n2. \n3. '
        }
      ]
    }));
  };

  const removeSkill = (id: string): void => {
    setDraft((d) => ({ ...d, skills: d.skills.filter((s) => s.id !== id) }));
  };

  return (
    <section className="settings-section">
      <h3>自定义技能</h3>
      <p className="hint">
        技能是注入系统提示词的工作流剧本（Markdown），保存后会作为新卡片出现在首页任务类型中。
        例如「写单测」「重构 Vue2→Vue3」「i18n 抽取」等团队专属流程。
      </p>
      {draft.skills.map((s) => (
        <div key={s.id} className="provider-card">
          <div className="provider-row">
            <input
              className="input input-sm skill-icon"
              maxLength={2}
              title="图标（emoji）"
              value={s.icon}
              onChange={(e) => updateSkill(s.id, { icon: e.target.value })}
            />
            <input
              className="input input-sm"
              placeholder="技能名称"
              value={s.name}
              onChange={(e) => updateSkill(s.id, { name: e.target.value })}
            />
            <input
              className="input input-sm"
              placeholder="一句话描述"
              value={s.description}
              onChange={(e) => updateSkill(s.id, { description: e.target.value })}
            />
            <button className="icon-btn" title="删除" onClick={() => removeSkill(s.id)}>
              🗑
            </button>
          </div>
          <div className="provider-row">
            <textarea
              className="input mono skill-content"
              rows={5}
              placeholder="Markdown 工作流剧本…"
              value={s.content}
              onChange={(e) => updateSkill(s.id, { content: e.target.value })}
            />
          </div>
        </div>
      ))}
      <button className="btn btn-ghost" onClick={addSkill}>
        ＋ 添加技能
      </button>
    </section>
  );
}
