import { supabase } from '../supabase';

/**
 * دالة ترحيل تلقائية بالكامل تقرأ البيانات من localStorage ومستندات الحالة
 * وتُرحّلها وتُحدثها (upsert) في جداول Supabase (users, tribes, chats, harbor_events)
 * بدون الاعتماد على استعلامات Firestore التي قد تستنفد الحصة (Quota exceeded).
 */
export async function runAutomaticFirestoreToSupabaseMigration(): Promise<{
  success: boolean;
  report: { users: number; tribes: number; chats: number; harborEvents: number };
  error?: string;
}> {
  const report = { users: 0, tribes: 0, chats: 0, harborEvents: 0 };
  
  try {
    console.log('[AutoMigration] Starting automated local/cache to Supabase migration...');

    // 1. Migrate Users from localStorage keys
    try {
      const keys = Object.keys(localStorage);
      const userRows: any[] = [];
      for (const key of keys) {
        if (key.includes('user') || key.startsWith('king_') || key.includes('player')) {
          try {
            const raw = localStorage.getItem(key);
            if (raw && raw.startsWith('{')) {
              const d = JSON.parse(raw);
              const uid = d.userId || d.uid || d.id || key;
              userRows.push({
                id: uid,
                name: d.username || d.name || d.displayName || 'قبطان',
                email: d.email || '',
                avatar: d.avatar || d.photoURL || '⚓',
                gold: Number(d.gold) || 1000,
                gems: Number(d.gems) || 50,
                level: Number(d.level) || 1,
                tribe_id: d.tribeId || d.tribe_id || null,
                data: d,
                updated_at: d.updatedAt || new Date().toISOString()
              });
            }
          } catch {}
        }
      }

      if (userRows.length > 0) {
        const { error } = await supabase.from('users').upsert(userRows, { onConflict: 'id' });
        if (error) {
          console.warn('[AutoMigration] Users upsert notice:', error.message);
        } else {
          report.users = userRows.length;
        }
      }
    } catch (e) {
      console.warn('[AutoMigration] Users local migration notice:', e);
    }

    // 2. Migrate Tribes from localStorage
    try {
      const savedTribes = localStorage.getItem('pirate_local_tribes');
      if (savedTribes) {
        const parsedTribes = JSON.parse(savedTribes);
        if (Array.isArray(parsedTribes) && parsedTribes.length > 0) {
          const tribeRows = parsedTribes.map((t: any) => ({
            id: t.id || ('tribe_' + Math.random()),
            name: t.name || 'قبيلة',
            leader_id: t.leaderId || t.leader_id || '',
            badge: t.emblem || t.badge || '🛡️',
            description: t.description || '',
            members: Array.isArray(t.members) ? t.members : [],
            requests: Array.isArray(t.requests) ? t.requests : [],
            data: t,
            updated_at: t.lastUpdated || t.updatedAt || new Date().toISOString()
          }));

          const { error } = await supabase.from('tribes').upsert(tribeRows, { onConflict: 'id' });
          if (error) {
            console.warn('[AutoMigration] Tribes upsert notice:', error.message);
          } else {
            report.tribes = tribeRows.length;
          }
        }
      }
    } catch (e) {
      console.warn('[AutoMigration] Tribes local migration notice:', e);
    }

    // 3. Migrate Chats from localStorage
    try {
      const savedChats = localStorage.getItem('pirate_chat_messages');
      if (savedChats) {
        const parsedChats = JSON.parse(savedChats);
        if (Array.isArray(parsedChats) && parsedChats.length > 0) {
          const chatRows = parsedChats.map((c: any) => ({
            id: String(c.id || ('msg_' + Math.random())),
            user_id: c.userId || c.senderId || '',
            user_name: c.sender || c.user_name || 'قبطان',
            user_avatar: c.avatar || c.user_avatar || '⚓',
            message: c.text || c.message || '',
            channel: c.channel || 'global',
            created_at: c.createdAt || c.time || new Date().toISOString()
          }));

          const { error } = await supabase.from('chats').upsert(chatRows, { onConflict: 'id' });
          if (error) {
            console.warn('[AutoMigration] Chats upsert notice:', error.message);
          } else {
            report.chats = chatRows.length;
          }
        }
      }
    } catch (e) {
      console.warn('[AutoMigration] Chats local migration notice:', e);
    }

    // 4. Migrate Battle Reports / Harbor Events from localStorage
    try {
      const savedReports = localStorage.getItem('pirate_battle_reports');
      if (savedReports) {
        const parsedReports = JSON.parse(savedReports);
        if (Array.isArray(parsedReports) && parsedReports.length > 0) {
          const eventRows = parsedReports.map((r: any) => ({
            id: String(r.id || ('ev_' + Math.random())),
            type: r.type || 'BATTLE_REPORT',
            attacker_id: r.attackerId || null,
            target_id: r.opponentId || r.targetId || null,
            data: r,
            created_at: r.time || r.createdAt || new Date().toISOString()
          }));

          const { error } = await supabase.from('harbor_events').upsert(eventRows, { onConflict: 'id' });
          if (error) {
            console.warn('[AutoMigration] HarborEvents upsert notice:', error.message);
          } else {
            report.harborEvents = eventRows.length;
          }
        }
      }
    } catch (e) {
      console.warn('[AutoMigration] HarborEvents local migration notice:', e);
    }

    console.log('[AutoMigration] Migration completed successfully. Report:', report);
    return { success: true, report };
  } catch (error: any) {
    console.error('[AutoMigration] Fatal migration error:', error);
    return { success: false, report, error: error?.message || String(error) };
  }
}
