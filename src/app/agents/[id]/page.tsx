"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Input, Textarea, Select } from "@/components/ui/Input";
import { ToolAccessPanel } from "@/components/agents/ToolAccessPanel";
import { Badge } from "@/components/ui/Badge";

interface Agent {
  id: string;
  name: string;
  role: string | null;
  session_key: string;
  status: "active" | "idle" | "blocked";
  model: string | null;
  soul: string | null;
  identity: string | null;
  skills: string[] | null;
  current_task_id: string | null;
  last_heartbeat: string | null;
  created_at: string;
  updated_at: string;
}

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  updated_at: string;
}

interface Activity {
  id: string;
  activity_type: string;
  message: string;
  task_id: string | null;
  created_at: string;
}

type TabType = "config" | "soul" | "tools" | "tasks" | "logs";

const agentEmojis: Record<string, string> = {
  robbie: "🤖",
  adan: "💻",
  adam: "💰",
  amanda: "🛠️",
  leo: "🎨",
  maya: "📣",
  zaldy: "📐",
  main: "🤖",
};

const MODEL_OPTIONS = [
  { value: "", label: "Not set" },
  { value: "claude-opus-4-6", label: "Claude Opus 4.6" },
  { value: "claude-sonnet-4-6", label: "Claude Sonnet 4.6" },
  { value: "claude-haiku-4-5-20251001", label: "Claude Haiku 4.5" },
  { value: "gpt-4o", label: "GPT-4o" },
  { value: "gpt-4o-mini", label: "GPT-4o Mini" },
  { value: "other", label: "Other" },
];

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "idle", label: "Idle" },
  { value: "blocked", label: "Blocked" },
];

export default function AgentDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>("config");
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const fetchAgent = useCallback(async () => {
    try {
      const res = await fetch(`/api/agents/${params.id}`);
      if (!res.ok) {
        setAgent(null);
        return;
      }
      const data = await res.json();
      setAgent(data.agent);
      setTasks(data.tasks || []);
      setActivity(data.activity || []);
    } catch (err) {
      console.error("Error fetching agent:", err);
    } finally {
      setLoading(false);
    }
  }, [params.id]);

  useEffect(() => {
    fetchAgent();
  }, [fetchAgent]);

  const showSaved = (msg: string) => {
    setSaveMessage(msg);
    setTimeout(() => setSaveMessage(null), 3000);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-900 p-8">
        <div className="text-gray-400">Loading agent...</div>
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="min-h-screen bg-gray-900 p-8">
        <div className="text-red-400">Agent not found</div>
        <Button onClick={() => router.push("/agents")} className="mt-4">
          Back to Agents
        </Button>
      </div>
    );
  }

  const emoji = agentEmojis[agent.name.toLowerCase()] || "🤖";
  const timeSinceHeartbeat = agent.last_heartbeat
    ? getTimeSince(new Date(agent.last_heartbeat))
    : "never";

  const tabs: { key: TabType; label: string; count?: number }[] = [
    { key: "config", label: "Config" },
    { key: "soul", label: "Soul & Identity" },
    { key: "tools", label: "Tools" },
    { key: "tasks", label: "Tasks", count: tasks.filter((t) => t.status !== "done").length },
    { key: "logs", label: "Logs", count: activity.length },
  ];

  return (
    <div className="min-h-screen bg-gray-900">
      {/* Save toast */}
      {saveMessage && (
        <div className="fixed top-4 right-4 bg-green-600 text-white px-4 py-2 rounded-lg shadow-lg z-50">
          {saveMessage}
        </div>
      )}

      {/* Header */}
      <div className="border-b border-gray-800 p-6">
        <div className="max-w-6xl mx-auto">
          <button
            onClick={() => router.push("/agents")}
            className="text-gray-400 hover:text-white mb-4 flex items-center gap-2"
          >
            ← Back to Agents
          </button>
          <div className="flex items-center gap-4">
            <div className="text-5xl">{emoji}</div>
            <div className="flex-1">
              <div className="flex items-center gap-3">
                <h1 className="text-2xl font-bold text-white">{agent.name}</h1>
                <Badge
                  variant={
                    agent.status === "active"
                      ? "success"
                      : agent.status === "blocked"
                        ? "error"
                        : "default"
                  }
                >
                  {agent.status}
                </Badge>
                {agent.model && (
                  <span className="text-xs bg-gray-700 text-gray-300 px-2 py-1 rounded">
                    {agent.model}
                  </span>
                )}
              </div>
              {agent.role && <p className="text-gray-400 mt-1">{agent.role}</p>}
              <div className="flex items-center gap-4 mt-1 text-xs text-gray-500">
                <span>Last seen: {timeSinceHeartbeat}</span>
                <span>Session: {agent.session_key}</span>
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={fetchAgent}>
              Refresh
            </Button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-gray-800">
        <div className="max-w-6xl mx-auto flex gap-1 p-2">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 rounded-lg transition-colors flex items-center gap-2 ${
                activeTab === tab.key
                  ? "bg-blue-600 text-white"
                  : "text-gray-400 hover:text-white hover:bg-gray-800"
              }`}
            >
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && (
                <span className="text-xs bg-gray-700 px-1.5 py-0.5 rounded-full">
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="max-w-6xl mx-auto p-6">
        {activeTab === "config" && (
          <ConfigTab
            agent={agent}
            saving={saving}
            onSave={async (updates) => {
              setSaving(true);
              try {
                const res = await fetch(`/api/agents/${agent.id}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(updates),
                });
                if (res.ok) {
                  const data = await res.json();
                  setAgent(data.agent);
                  showSaved("Config saved");
                }
              } catch (err) {
                console.error("Save error:", err);
              } finally {
                setSaving(false);
              }
            }}
          />
        )}
        {activeTab === "soul" && (
          <SoulTab
            agent={agent}
            saving={saving}
            onSave={async (updates) => {
              setSaving(true);
              try {
                const res = await fetch(`/api/agents/${agent.id}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify(updates),
                });
                if (res.ok) {
                  const data = await res.json();
                  setAgent(data.agent);
                  showSaved("Soul & identity saved");
                }
              } catch (err) {
                console.error("Save error:", err);
              } finally {
                setSaving(false);
              }
            }}
          />
        )}
        {activeTab === "tools" && (
          <ToolsTab
            agent={agent}
            onSave={() => showSaved("Tools saved")}
          />
        )}
        {activeTab === "tasks" && <TasksTab tasks={tasks} />}
        {activeTab === "logs" && <LogsTab activity={activity} />}
      </div>
    </div>
  );
}

// ─── Config Tab ───────────────────────────────────────────────────────────────

function ConfigTab({
  agent,
  saving,
  onSave,
}: {
  agent: Agent;
  saving: boolean;
  onSave: (updates: Partial<Agent>) => Promise<void>;
}) {
  const [name, setName] = useState(agent.name);
  const [role, setRole] = useState(agent.role || "");
  const [model, setModel] = useState(
    MODEL_OPTIONS.some((o) => o.value === agent.model) ? (agent.model || "") : (agent.model ? "other" : "")
  );
  const [status, setStatus] = useState(agent.status);
  const [customModel, setCustomModel] = useState(
    agent.model && !MODEL_OPTIONS.some((o) => o.value === agent.model) ? agent.model : ""
  );

  function getModelValue(): string {
    if (model === "other") return customModel;
    return model;
  }

  const hasChanges =
    name !== agent.name ||
    role !== (agent.role || "") ||
    getModelValue() !== (agent.model || "") ||
    status !== agent.status;

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="bg-gray-800 rounded-lg p-6 space-y-4">
        <h3 className="text-lg font-medium text-white">Agent Configuration</h3>

        <Input
          label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Agent name"
        />

        <Input
          label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          placeholder="What does this agent do?"
        />

        <Select
          label="Model"
          value={model}
          options={MODEL_OPTIONS}
          onChange={(e) => {
            setModel(e.target.value);
            if (e.target.value !== "other") setCustomModel("");
          }}
        />

        {model === "other" && (
          <Input
            label="Custom Model ID"
            value={customModel}
            onChange={(e) => setCustomModel(e.target.value)}
            placeholder="e.g. claude-sonnet-4-5-20250514"
          />
        )}

        <Select
          label="Status"
          value={status}
          options={STATUS_OPTIONS}
          onChange={(e) => setStatus(e.target.value as Agent["status"])}
        />
      </div>

      {/* Read-only metadata */}
      <div className="bg-gray-800 rounded-lg p-6">
        <h3 className="text-lg font-medium text-white mb-4">Metadata</h3>
        <dl className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-gray-400">Agent ID</dt>
            <dd className="text-white font-mono">{agent.id}</dd>
          </div>
          <div>
            <dt className="text-gray-400">Session Key</dt>
            <dd className="text-white font-mono">{agent.session_key}</dd>
          </div>
          <div>
            <dt className="text-gray-400">Last Heartbeat</dt>
            <dd className="text-white">
              {agent.last_heartbeat
                ? new Date(agent.last_heartbeat).toLocaleString()
                : "Never"}
            </dd>
          </div>
          <div>
            <dt className="text-gray-400">Created</dt>
            <dd className="text-white">{new Date(agent.created_at).toLocaleString()}</dd>
          </div>
          <div>
            <dt className="text-gray-400">Current Task</dt>
            <dd className="text-white font-mono">{agent.current_task_id || "None"}</dd>
          </div>
          <div>
            <dt className="text-gray-400">Last Updated</dt>
            <dd className="text-white">{new Date(agent.updated_at).toLocaleString()}</dd>
          </div>
        </dl>
      </div>

      {hasChanges && (
        <div className="flex gap-3 sticky bottom-6">
          <Button
            onClick={() =>
              onSave({
                name,
                role: role || null,
                model: getModelValue() || null,
                status,
              } as Partial<Agent>)
            }
            loading={saving}
          >
            Save Config
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setName(agent.name);
              setRole(agent.role || "");
              setModel(
                MODEL_OPTIONS.some((o) => o.value === agent.model)
                  ? (agent.model || "")
                  : (agent.model ? "other" : "")
              );
              setCustomModel(
                agent.model && !MODEL_OPTIONS.some((o) => o.value === agent.model) ? agent.model : ""
              );
              setStatus(agent.status);
            }}
          >
            Discard
          </Button>
        </div>
      )}
    </div>
  );
}

// ─── Soul & Identity Tab ──────────────────────────────────────────────────────

function SoulTab({
  agent,
  saving,
  onSave,
}: {
  agent: Agent;
  saving: boolean;
  onSave: (updates: Partial<Agent>) => Promise<void>;
}) {
  const [soul, setSoul] = useState(agent.soul || "");
  const [identity, setIdentity] = useState(agent.identity || "");
  const [skillsText, setSkillsText] = useState(
    (agent.skills || []).join("\n")
  );

  const hasChanges =
    soul !== (agent.soul || "") ||
    identity !== (agent.identity || "") ||
    skillsText !== (agent.skills || []).join("\n");

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Soul */}
      <div className="bg-gray-800 rounded-lg p-6">
        <h3 className="text-lg font-medium text-white mb-2">Soul</h3>
        <p className="text-sm text-gray-400 mb-3">
          The agent&apos;s core personality, purpose, and behavioral guidelines. This is the
          agent&apos;s SOUL.md — who they are and how they operate.
        </p>
        <Textarea
          value={soul}
          onChange={(e) => setSoul(e.target.value)}
          placeholder={"You are Robbie, a development agent for the DeHyl squad.\nYou focus on building reliable, well-tested code...\nYou always report progress to Mission Control..."}
          rows={10}
          className="font-mono text-sm"
        />
      </div>

      {/* Identity */}
      <div className="bg-gray-800 rounded-lg p-6">
        <h3 className="text-lg font-medium text-white mb-2">Identity</h3>
        <p className="text-sm text-gray-400 mb-3">
          Short identity statement — how the agent introduces itself and what it&apos;s known for.
        </p>
        <Textarea
          value={identity}
          onChange={(e) => setIdentity(e.target.value)}
          placeholder="I'm Robbie, the squad's main development agent. I build features, fix bugs, and keep the codebase clean."
          rows={3}
          className="font-mono text-sm"
        />
      </div>

      {/* Skills */}
      <div className="bg-gray-800 rounded-lg p-6">
        <h3 className="text-lg font-medium text-white mb-2">Skills</h3>
        <p className="text-sm text-gray-400 mb-3">
          One skill per line. These describe what the agent can do.
        </p>
        <Textarea
          value={skillsText}
          onChange={(e) => setSkillsText(e.target.value)}
          placeholder={"TypeScript development\nReact & Next.js\nAPI design\nCode review\nTesting"}
          rows={6}
          className="font-mono text-sm"
        />
      </div>

      {hasChanges && (
        <div className="flex gap-3 sticky bottom-6">
          <Button
            onClick={() =>
              onSave({
                soul: soul || null,
                identity: identity || null,
                skills: skillsText
                  ? skillsText.split("\n").filter((s) => s.trim())
                  : null,
              } as Partial<Agent>)
            }
            loading={saving}
          >
            Save Soul & Identity
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setSoul(agent.soul || "");
              setIdentity(agent.identity || "");
              setSkillsText((agent.skills || []).join("\n"));
            }}
          >
            Discard
          </Button>
        </div>
      )}
    </div>
  );
}

// ─── Tools Tab ────────────────────────────────────────────────────────────────

function ToolsTab({
  agent,
  onSave,
}: {
  agent: Agent;
  onSave: () => void;
}) {
  const handleSave = async (tools: Record<string, boolean>) => {
    try {
      const res = await fetch(`/api/agents/${agent.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tools }),
      });
      if (res.ok) onSave();
    } catch (err) {
      console.error("Error saving tools:", err);
    }
  };

  return (
    <ToolAccessPanel
      agentId={agent.id}
      initialTools={{}}
      onSave={handleSave}
    />
  );
}

// ─── Tasks Tab ────────────────────────────────────────────────────────────────

const statusColors: Record<string, string> = {
  inbox: "bg-gray-700 text-gray-300",
  assigned: "bg-blue-900 text-blue-300",
  in_progress: "bg-indigo-900 text-indigo-300",
  review: "bg-yellow-900 text-yellow-300",
  blocked: "bg-red-900 text-red-300",
  done: "bg-green-900 text-green-300",
};

const priorityIndicators: Record<string, string> = {
  urgent: "border-l-red-500",
  high: "border-l-orange-500",
  medium: "border-l-blue-500",
  low: "border-l-gray-500",
};

function TasksTab({ tasks }: { tasks: Task[] }) {
  const active = tasks.filter((t) => t.status !== "done");
  const completed = tasks.filter((t) => t.status === "done");

  return (
    <div className="space-y-6">
      {/* Active tasks */}
      <div>
        <h3 className="text-lg font-medium text-white mb-3">
          Active Tasks ({active.length})
        </h3>
        {active.length === 0 ? (
          <p className="text-gray-500 text-sm">No active tasks assigned</p>
        ) : (
          <div className="space-y-2">
            {active.map((task) => (
              <TaskRow key={task.id} task={task} />
            ))}
          </div>
        )}
      </div>

      {/* Completed tasks */}
      {completed.length > 0 && (
        <div>
          <h3 className="text-lg font-medium text-gray-400 mb-3">
            Completed ({completed.length})
          </h3>
          <div className="space-y-2 opacity-60">
            {completed.slice(0, 10).map((task) => (
              <TaskRow key={task.id} task={task} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function TaskRow({ task }: { task: Task }) {
  return (
    <div
      className={`bg-gray-800 rounded-lg p-4 border-l-4 ${priorityIndicators[task.priority] || "border-l-gray-700"}`}
    >
      <div className="flex justify-between items-start">
        <div className="flex-1">
          <span className="text-white">{task.title}</span>
          {task.description && (
            <p className="text-gray-400 text-sm mt-1 line-clamp-2">
              {task.description}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 ml-4">
          <span className="text-xs uppercase text-gray-500">{task.priority}</span>
          <span
            className={`text-xs px-2 py-1 rounded ${statusColors[task.status] || "bg-gray-700 text-gray-300"}`}
          >
            {task.status.replace("_", " ")}
          </span>
        </div>
      </div>
      <div className="flex gap-4 mt-2 text-xs text-gray-500">
        {task.due_date && <span>Due: {new Date(task.due_date).toLocaleDateString()}</span>}
        <span>Updated: {getTimeSince(new Date(task.updated_at))}</span>
      </div>
    </div>
  );
}

// ─── Logs Tab ─────────────────────────────────────────────────────────────────

const activityIcons: Record<string, string> = {
  heartbeat: "💓",
  task_created: "📝",
  task_updated: "✏️",
  task_completed: "✅",
  task_assigned: "📋",
  task_deleted: "🗑️",
  agent_config_updated: "⚙️",
  code_pushed: "🚀",
  error: "❌",
  note: "📌",
  status_update: "📊",
  message_added: "💬",
};

function LogsTab({ activity }: { activity: Activity[] }) {
  // Filter out noisy heartbeats by default
  const [showHeartbeats, setShowHeartbeats] = useState(false);

  const filtered = showHeartbeats
    ? activity
    : activity.filter((a) => a.activity_type !== "heartbeat");

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-lg font-medium text-white">
          Activity Log ({filtered.length})
        </h3>
        <label className="flex items-center gap-2 text-sm text-gray-400 cursor-pointer">
          <input
            type="checkbox"
            checked={showHeartbeats}
            onChange={(e) => setShowHeartbeats(e.target.checked)}
            className="rounded bg-gray-700 border-gray-600"
          />
          Show heartbeats
        </label>
      </div>

      {filtered.length === 0 ? (
        <p className="text-gray-500 text-sm">No activity recorded yet</p>
      ) : (
        <div className="space-y-1">
          {filtered.map((entry) => (
            <div
              key={entry.id}
              className="flex items-start gap-3 py-2 px-3 rounded hover:bg-gray-800/50"
            >
              <span className="text-base mt-0.5">
                {activityIcons[entry.activity_type] || "📄"}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm text-gray-300 break-words">{entry.message}</p>
                <p className="text-xs text-gray-600 mt-0.5">
                  {new Date(entry.created_at).toLocaleString()}
                  {entry.task_id && (
                    <span className="ml-2 text-gray-500">
                      Task: {entry.task_id.slice(0, 8)}...
                    </span>
                  )}
                </p>
              </div>
              <span className="text-xs text-gray-600 whitespace-nowrap">
                {getTimeSince(new Date(entry.created_at))}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getTimeSince(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
