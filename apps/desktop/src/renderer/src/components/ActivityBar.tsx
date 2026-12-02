import { useApp, type Activity } from "../store";
import { formatCountBadge, formatCountLabel } from "../ui/formatCount";
import { IBrain, IChat, IDownload, IFiles, IGear, IGit, ISearch, ITeam } from "../ui/icons";
import { useTeam } from "./team/teamStore";

const ITEMS: Array<{ id: Activity; label: string; icon: typeof IFiles; needsWs?: boolean }> = [
  { id: "explorer", label: "Explorer", icon: IFiles, needsWs: true },
  { id: "search", label: "Search", icon: ISearch, needsWs: true },
  { id: "git", label: "Source control", icon: IGit, needsWs: true },
  { id: "chats", label: "Chats", icon: IChat, needsWs: true },
];

const SCREENS = new Set<Activity>(["team", "hub", "memory", "settings"]);

export function ActivityBar({ edge = "left" }: { edge?: "left" | "right" }) {
  const { activity, sidebar, workspace, git, set } = useApp();
  const unread = useTeam((s) => s.unread);
  const pick = (id: Activity) => {
    if (id === activity && !SCREENS.has(id)) set({ sidebar: !sidebar });
    else set({ activity: id, sidebar: true });
  };
  const btn = (id: Activity, label: string, Icon: typeof IFiles, badge?: number, badgeKind?: "git" | "count") => {
    const on = activity === id && (sidebar || SCREENS.has(id));
    const chip = badge != null ? formatCountBadge(badge) : null;
    const tip = badge != null && badge > 0 ? `${label} — ${formatCountLabel(badge, badgeKind === "git" ? "change" : "item")}` : label;
    return (
      <button
        key={id}
        title={tip}
        aria-label={tip}
        data-testid={`activity-${id}`}
        onClick={() => pick(id)}
        className={`activity-btn${on ? " activity-btn--on" : ""}`}
      >
        {on && <span className={`activity-btn__rail${edge === "right" ? " activity-btn__rail--right" : ""}`} aria-hidden />}
        <Icon size={16} />
        {chip && <span className={`activity-btn__badge${badgeKind === "git" ? " activity-btn__badge--git" : ""}`}>{chip}</span>}
      </button>
    );
  };
  return (
    <nav
      className={`activity-bar flex shrink-0 flex-col items-center gap-1 bg-bg py-1.5 ${edge === "right" ? "border-l border-line" : "border-r border-line"}`}
      style={{ width: "var(--activity-w)" }}
      data-testid="activity-bar"
      data-edge={edge}
    >
      {ITEMS.filter((i) => !i.needsWs || workspace).map((i) =>
        btn(i.id, i.label, i.icon, i.id === "git" ? git.dirty : undefined, i.id === "git" ? "git" : undefined),
      )}
      {btn("team", "Team hub", ITeam, unread, "count")}
      {btn("hub", "Models hub", IDownload)}
      <div className="flex-1" />
      {btn("memory", "Memory", IBrain)}
      {btn("settings", "Settings (Ctrl+,)", IGear)}
    </nav>
  );
}
