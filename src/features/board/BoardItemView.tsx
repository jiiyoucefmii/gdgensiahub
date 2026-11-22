import { memo, useEffect, useRef, useState } from 'react';
import { deptById, SECTION_COLORS, STICKY_COLORS } from '../../../shared/constants';
import type { BoardItem, Task, User } from '../../../shared/types';
import { Icon } from '../../components/ui';
import { firstName } from '../../lib/format';

export const stickyBg = (c: string) => STICKY_COLORS.find((s) => s.id === c)?.bg ?? STICKY_COLORS[0].bg;
export const sectionStyle = (c: string) => SECTION_COLORS.find((s) => s.id === c) ?? SECTION_COLORS[0];

function stickyFont(text: string, w: number) {
  const n = text.length;
  const base = n < 24 ? 24 : n < 60 ? 20 : n < 120 ? 16 : n < 220 ? 14 : 12;
  return (base * w) / 200;
}

interface Props {
  item: BoardItem;
  selected: boolean;
  editing: boolean;
  remoteMoving: boolean;
  author?: User;
  meId: number;
  task?: Task;
  showHandle: boolean;
  onCommitText: (id: number, text: string) => void;
  onStopEditing: () => void;
  onVote: (id: number) => void;
  onOpenTask: (taskId: number) => void;
}

function Editor({ value, onDone, className = 'b-edit', style }: { value: string; onDone: (v: string) => void; className?: string; style?: React.CSSProperties }) {
  const [v, setV] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      className={className}
      style={style}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => onDone(v)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) (e.target as HTMLTextAreaElement).blur();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    />
  );
}

export const BoardItemView = memo(function BoardItemView({ item, selected, editing, remoteMoving, author, meId, task, showHandle, onCommitText, onStopEditing, onVote, onOpenTask }: Props) {
  const done = (v: string) => {
    if (v !== item.text) onCommitText(item.id, v);
    onStopEditing();
  };
  const cls = `b-item ${selected ? 'selected' : ''} ${remoteMoving ? 'remote-moving' : ''}`;
  const pos: React.CSSProperties = { left: item.x, top: item.y, width: item.w, zIndex: item.z };
  const handle = showHandle ? <div className="b-handle" data-handle={item.id} /> : null;
  const votes =
    item.votes.length > 0 ? (
      <div
        className={`b-votes ${item.votes.includes(meId) ? 'mine' : ''}`}
        data-ui
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => onVote(item.id)}
        title={`${item.votes.length} vote${item.votes.length > 1 ? 's' : ''}`}
      >
        <Icon name="thumb_up" fill />
        {item.votes.length}
      </div>
    ) : null;
  const taskBadge =
    item.taskId && task ? (
      <div className="b-task" data-ui onPointerDown={(e) => e.stopPropagation()} onClick={() => onOpenTask(item.taskId!)} title={`Task for ${deptById(task.department)?.name}: ${task.title}`}>
        <Icon name={task.status === 'done' ? 'check_circle' : deptById(task.department)?.icon ?? 'task_alt'} fill={task.status === 'done'} />
        {deptById(task.department)?.short} task
      </div>
    ) : null;

  if (item.type === 'section') {
    const s = sectionStyle(item.color);
    return (
      <div className={`${cls} b-section`} data-item={item.id} style={{ ...pos, height: item.h, background: s.bg, borderColor: s.border }}>
        <div className="b-section-title" style={{ background: s.border, color: s.ink }}>
          {editing ? <Editor value={item.text} onDone={done} /> : item.text || 'Section'}
        </div>
        {handle}
      </div>
    );
  }

  if (item.type === 'text') {
    const fs = Math.max(12, Math.round(item.h * 0.6)) || 24;
    return (
      <div className={`${cls} b-text-item`} data-item={item.id} style={{ ...pos, fontSize: Math.min(fs, 72) }}>
        {editing ? <Editor value={item.text} onDone={done} style={{ minHeight: '1.3em', fontFamily: 'var(--font-display)' }} /> : item.text || <span className="faint">Text</span>}
        {handle}
      </div>
    );
  }

  if (item.type === 'shape') {
    const bg = stickyBg(item.color);
    return (
      <div className={`${cls} b-shape`} data-item={item.id} style={{ ...pos, height: item.h, fontSize: 16 }}>
        <svg viewBox={`0 0 ${item.w} ${item.h}`} preserveAspectRatio="none">
          {item.shape === 'ellipse' ? (
            <ellipse cx={item.w / 2} cy={item.h / 2} rx={item.w / 2} ry={item.h / 2} fill={bg} stroke="rgba(0,0,0,.25)" strokeWidth="1.5" />
          ) : item.shape === 'diamond' ? (
            <polygon points={`${item.w / 2},0 ${item.w},${item.h / 2} ${item.w / 2},${item.h} 0,${item.h / 2}`} fill={bg} stroke="rgba(0,0,0,.25)" strokeWidth="1.5" />
          ) : (
            <rect x="0" y="0" width={item.w} height={item.h} rx="10" fill={bg} stroke="rgba(0,0,0,.25)" strokeWidth="1.5" />
          )}
        </svg>
        {editing ? <Editor value={item.text} onDone={done} /> : <div className="b-text">{item.text}</div>}
        {votes}
        {taskBadge}
        {handle}
      </div>
    );
  }

  // sticky
  return (
    <div className={`${cls} b-sticky`} data-item={item.id} style={{ ...pos, height: item.h, background: stickyBg(item.color), fontSize: stickyFont(item.text, item.w) }}>
      {editing ? (
        <Editor value={item.text} onDone={done} />
      ) : (
        <div className={`b-text ${item.text ? '' : 'placeholder'}`}>{item.text || 'Double-click to write'}</div>
      )}
      {author && <div className="b-author">{firstName(author.name)}</div>}
      {votes}
      {taskBadge}
      {handle}
    </div>
  );
});
