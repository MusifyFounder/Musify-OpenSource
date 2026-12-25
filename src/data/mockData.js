// Clean initial state: no hardcoded dummy tracks
export const DEMO_TRACKS = [];

export const FEATURED_GENRES = [
  { id: 'synthwave', name: 'Synthwave', color: 'from-pink-500/30 to-purple-500/20', icon: 'Music', query: 'synthwave 80s retro' },
  { id: 'lofi', name: 'Lo-Fi Chill', color: 'from-emerald-500/30 to-teal-500/20', icon: 'Coffee', query: 'lofi hip hop chill beats' },
  { id: 'cyberpunk', name: 'Cyberpunk', color: 'from-cyan-500/30 to-blue-500/20', icon: 'Zap', query: 'cyberpunk dark techno electro' },
  { id: 'rock', name: 'Classic Rock', color: 'from-amber-500/30 to-red-500/20', icon: 'Flame', query: 'queen bohemian rock anthems' },
  { id: 'deepfocus', name: 'Deep Focus', color: 'from-indigo-500/30 to-purple-500/20', icon: 'Headphones', query: 'deep focus ambient electronic' },
  { id: 'pop', name: 'Top Hits', color: 'from-rose-500/30 to-amber-500/20', icon: 'Radio', query: 'top hits global billboard' },
];
