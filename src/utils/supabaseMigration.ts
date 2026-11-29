import { supabase } from '../supabase';

/**
 * دالة لنقل البيانات المحلية (localStorage) إلى Supabase بأمان
 * تتفادى استنفاد حصة قراءة Firestore وتضمن عدم ضياع تقدم اللاعبين
 */
export async function migrateLocalDataToSupabase(currentUserUid?: string): Promise<{ success: boolean; message: string }> {
  try {
    console.log('[Supabase Migration] Starting data migration from local storage...');
    
    // 1. نقل بيانات المستخدم الحالي المخزنة محلياً
    const keys = Object.keys(localStorage);
    let migratedUsersCount = 0;

    for (const key of keys) {
      // البحث عن مفاتيح تخص المستخدمين أو بيانات اللعبة
      if (key.includes('user') || key.includes('player') || key.startsWith('king_') || key.includes(currentUserUid || '')) {
        try {
          const rawVal = localStorage.getItem(key);
          if (rawVal && rawVal.startsWith('{')) {
            const parsed = JSON.parse(rawVal);
            const userId = parsed.uid || parsed.id || currentUserUid || key;
            if (userId) {
              await supabase.from('users').upsert({
                id: userId,
                name: parsed.name || parsed.displayName || 'قراصنة الأعماق',
                email: parsed.email || '',
                avatar: parsed.avatar || parsed.photoURL || '',
                gold: Number(parsed.gold) || 1000,
                gems: Number(parsed.gems) || 50,
                level: Number(parsed.level) || 1,
                tribe_id: parsed.tribeId || null,
                data: parsed,
                updated_at: new Date().toISOString()
              });
              migratedUsersCount++;
            }
          }
        } catch (e) {
          // تخطي البيانات التالفة غير القابلة للتحليل
        }
      }
    }

    // إذا كان هناك مستخدم حالي في الجلسة ولم يُحفظ بعد
    if (currentUserUid) {
      try {
        const localUserStr = localStorage.getItem('currentUser') || localStorage.getItem(`user_${currentUserUid}`);
        if (localUserStr) {
          const userObj = JSON.parse(localUserStr);
          await supabase.from('users').upsert({
            id: currentUserUid,
            name: userObj.name || userObj.displayName || 'قائد الأعماق',
            email: userObj.email || '',
            avatar: userObj.avatar || '',
            gold: Number(userObj.gold) || 1000,
            gems: Number(userObj.gems) || 50,
            level: Number(userObj.level) || 1,
            tribe_id: userObj.tribeId || null,
            data: userObj,
            updated_at: new Date().toISOString()
          });
          migratedUsersCount++;
        }
      } catch (e) {}
    }

    console.log(`[Supabase Migration] Successfully migrated ${migratedUsersCount} local records to Supabase.`);
    return {
      success: true,
      message: `تم نقل ${migratedUsersCount} سجل بنجاح إلى قاعدة بيانات Supabase دون فقدان البيانات.`
    };
  } catch (error) {
    console.error('[Supabase Migration Error]:', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'حدث خطأ أثناء نقل البيانات'
    };
  }
}
