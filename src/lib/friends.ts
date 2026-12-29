import { allPages } from './remote';
import { supabase } from './supabase';

/** A friend, a request (incoming / sent) or a suggestion (someone who uploaded your AppSheet rows). */
export interface FriendRow { id: string | null; other: string; status: 'accepted' | 'pending' | 'suggested'; incoming: boolean; kind: 'friend' | 'suggestion'; name: string | null; handle: string | null; avatar_url: string | null }

export async function friendList(): Promise<FriendRow[]> {
  const { data, error } = await supabase.rpc('friend_list');
  if (error) throw error;
  return (data ?? []) as FriendRow[];
}
export async function acceptInvite(code: string): Promise<{ name: string | null; handle: string | null }> {
  const { data, error } = await supabase.rpc('accept_invite', { code });
  if (error) throw new Error(error.message);
  return ((data ?? [])[0] ?? { name: null, handle: null }) as { name: string | null; handle: string | null };
}
export async function findByHandle(h: string): Promise<{ id: string; name: string | null; handle: string | null; avatar_url: string | null } | null> {
  const { data, error } = await supabase.rpc('find_by_handle', { h });
  if (error) throw error;
  return (data ?? [])[0] ?? null;
}
export async function requestFriend(me: string, other: string): Promise<void> {
  const { error } = await supabase.from('friendships').insert({ requester: me, addressee: other });
  if (error && !/duplicate|unique/i.test(error.message)) throw error;
}
export async function answerRequest(id: string, accept: boolean): Promise<void> {
  const { error } = accept ? await supabase.from('friendships').update({ status: 'accepted' }).eq('id', id) : await supabase.from('friendships').delete().eq('id', id);
  if (error) throw error;
}
export async function removeFriend(id: string): Promise<void> {
  const { error } = await supabase.from('friendships').delete().eq('id', id);
  if (error) throw error;
}
export async function dismissSuggestion(me: string, from: string): Promise<void> {
  await supabase.from('friend_suggestions').delete().eq('user_id', me).eq('from_user', from);
}
export const inviteUrl = (code: string) => `${window.location.origin}/?invite=${code}`;

// ---------- activity feed and a friend's summary (never their lists) ----------
export interface Activity { id: string; user_id: string; name: string | null; handle: string | null; avatar_url: string | null; kind: 'started' | 'finished' | 'dropped' | 'season_rated' | 'show_rated';
  section: string; seasons_label: string | null; season: number | null; tier: string | null; score: number | null;
  /** the last season of an ended show you finished: the whole series' rating (My take); one-season show → only this one */
  show_tier?: string | null; show_score?: number | null; show_single?: boolean; platform: string | null; format: string | null; created_at: string;
  title_id: string; title: string; poster_url: string | null; year: number | null; mine?: boolean; coop_names?: string[] | null; can_delete?: boolean; reactions?: { emoji: string; count: number; mine: boolean }[] }
export async function activityFeed(before?: string): Promise<Activity[]> {
  const { data, error } = await supabase.rpc('activity_feed', { lim: 40, before: before ?? null });
  if (error) throw error;
  return (data ?? []) as Activity[];
}
export interface MiniTitle { pct?: number | null; title_id?: string; title: string; poster_url: string | null; section?: string; tier?: string | null; score?: number | null; dropped?: boolean; seasons_label?: string | null; platform?: string | null; format?: string | null; at?: string }
export interface FriendSummary {
  hidden?: boolean;   // they keep their page private
  profile: { name: string | null; handle: string | null; avatar_url: string | null } | null;
  now: MiniTitle[]; recent: MiniTitle[]; year: Record<string, number> | null; favorites: MiniTitle[];
  match: { common: number; pct: number | null; both: { title: string; poster_url: string | null; mine: string; theirs: string }[] } | null;
}
export async function friendSummary(friend: string): Promise<FriendSummary> {
  const { data, error } = await supabase.rpc('friend_summary', { friend });
  if (error) throw new Error(error.message);
  return data as FriendSummary;
}
/** title ids you already have — to say "In your lists" instead of offering to add */
/** My titles: title id → my entry (to open its card), so "already mine" can open it right away. */
export async function myTitleIds(): Promise<Map<string, { id: string; section: string }>> {
  // every title you have, page by page: a single read stops at 1000 rows, and then a title you own would look "new"
  const data = await allPages<{ id: string; title_id: string; section: string }>((a, b) => supabase.from('library').select('id, title_id, section').order('id').range(a, b) as never);
  return new Map(data.map((r) => [r.title_id, { id: r.id, section: r.section }]));
}

export async function deleteActivity(id: string): Promise<void> {
  const { error } = await supabase.from('activity').delete().eq('id', id);
  if (error) throw error;
}

// ---------- co-op invites ("Slava says you played Hades together") ----------
export interface CoopInvite { id: string; from_name: string | null; from_avatar: string | null; title: string; poster_url: string | null; platform: string | null; playing: boolean; finished_at: string | null }
export async function myCoopInvites(): Promise<CoopInvite[]> { const { data, error } = await supabase.rpc('my_coop_invites'); if (error) throw error; return (data ?? []) as CoopInvite[]; }
export async function answerCoop(id: string, accept: boolean) { const { error } = await supabase.rpc('answer_coop', { inv: id, accept }); if (error) throw new Error(error.message); }

/** Co-op invites I sent for a title: who, and whether they added it ("accepted"), said not me ("declined") or haven't answered yet. */
export async function sentCoopInvites(titleId: string): Promise<{ to_user: string; status: 'pending' | 'accepted' | 'declined' }[]> {
  const { data: me } = await supabase.auth.getUser();
  const { data } = await supabase.from('coop_invites').select('to_user, status').eq('title_id', titleId).eq('from_user', me.user?.id ?? '');
  return (data ?? []) as { to_user: string; status: 'pending' | 'accepted' | 'declined' }[];
}

export const REACTIONS = ['❤️', '🔥', '🤯', '😂', '😢', '💀', '🤝', '👀'] as const;
/** Put or take back your reaction on a feed event. */
export async function setReaction(activityId: string, emoji: string, on: boolean) {
  const { data: me } = await supabase.auth.getUser();
  const uid = me.user?.id; if (!uid) return;
  const q = on ? supabase.from('activity_reactions').insert({ activity_id: activityId, user_id: uid, emoji })
    : supabase.from('activity_reactions').delete().eq('activity_id', activityId).eq('user_id', uid).eq('emoji', emoji);
  const { error } = await q; if (error && !/duplicate/i.test(error.message)) throw error;
}

/** Your card: friends who have this title — playing (with progress), finished (with rating), in their backlog. */
export interface FriendOnTitle { id: string; name: string | null; avatar_url: string | null; status: 'playing' | 'done' | 'backlog' | 'dropped'; platform: string | null; tier: string | null; score: number | null; platinum?: boolean; steam_complete?: boolean; rated?: string | null; pct?: number | null; label?: string }
export async function friendsOnTitle(titleId: string): Promise<FriendOnTitle[]> {
  const { data, error } = await supabase.rpc('friends_on_title', { t: titleId });
  if (error) return [];
  return (data ?? []) as FriendOnTitle[];
}
