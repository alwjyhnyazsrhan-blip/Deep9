import { supabase } from '../supabase';
import { generateUuid } from '../services/supabaseDb';

/**
 * دالة ترحيل آمنة تقرأ فقط السجلات المحلية غير الموجودة في Supabase
 * وتُدخلها مرة واحدة باستخدام معرفات UUID صالحة دون الكتابة فوق بيانات Supabase الأحدث.
 */
export async function runAutomaticFirestoreToSupabaseMigration(): Promise<{
  success: boolean;
  report: { users: number; tribes: number; chats: number; harborEvents: number };
  error?: string;
}> {
  const report = { users: 0, tribes: 0, chats: 0, harborEvents: 0 };

  try {
    // Run at most once per browser profile unless forced
    if (localStorage.getItem('supabase_auto_migration_done_v2') === 'true') {
      return { success: true, report };
    }

    // 1. Migrate Tribes from localStorage if missing in Supabase
    try {
      const savedTribes = localStorage.getItem('pirate_local_tribes');
      if (savedTribes) {
        const parsedTribes = JSON.parse(savedTribes);
        if (Array.isArray(parsedTribes) && parsedTribes.length > 0) {
          const tribeRows = parsedTribes
            .filter((t: any) => t && t.id && t.name)
            .map((t: any) => ({
              id: String(t.id),
              name: String(t.name),
              leader_id: String(t.leaderId || t.leader_id || ''),
              badge: String(t.emblem || t.badge || '🛡️'),
              description: String(t.description || ''),
              members: Array.isArray(t.members) ? t.members : [],
              requests: Array.isArray(t.requests) ? t.requests : [],
              data: t,
              updated_at: t.lastUpdated || t.updatedAt || new Date().toISOString(),
            }));

          if (tribeRows.length > 0) {
            const { error } = await supabase
              .from('tribes')
              .upsert(tribeRows, { onConflict: 'id', ignoreDuplicates: true });
            if (error) {
              console.warn('[AutoMigration] Tribes upsert notice:', error.message);
            } else {
              report.tribes = tribeRows.length;
            }
          }
        }
      }
    } catch (e) {
      console.warn('[AutoMigration] Tribes local migration notice:', e);
    }

    // 2. Migrate Chats using UUID IDs (safe for both uuid and text primary keys)
    try {
      const savedChats = localStorage.getItem('pirate_chat_messages');
      if (savedChats) {
        const parsedChats = JSON.parse(savedChats);
        if (Array.isArray(parsedChats) && parsedChats.length > 0) {
          const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
          const chatRows = parsedChats
            .filter((c: any) => c && (c.text || c.message))
            .slice(-30)
            .map((c: any) => ({
              id: typeof c.id === 'string' && uuidRegex.test(c.id) ? c.id : generateUuid(),
              user_id: String(c.userId || c.senderId || ''),
              user_name: String(c.sender || c.user_name || 'قبطان'),
              user_avatar: String(c.avatar || c.user_avatar || '⚓'),
              message: String(c.text || c.message || ''),
              channel: String(c.channel || 'global'),
              created_at: c.createdAt || new Date().toISOString(),
            }));

          if (chatRows.length > 0) {
            const { error } = await supabase
              .from('chats')
              .upsert(chatRows, { onConflict: 'id', ignoreDuplicates: true });
            if (error) {
              console.warn('[AutoMigration] Chats upsert notice:', error.message);
            } else {
              report.chats = chatRows.length;
            }
          }
        }
      }
    } catch (e) {
      console.warn('[AutoMigration] Chats local migration notice:', e);
    }

    localStorage.setItem('supabase_auto_migration_done_v2', 'true');
    return { success: true, report };
  } catch (error: any) {
    console.error('[AutoMigration] Migration error:', error);
    return { success: false, report, error: error?.message || String(error) };
  }
}
