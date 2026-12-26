import { useCallback, useEffect, useState } from 'react';
import { api, extractApiError } from '../lib/api.js';
import { INITIAL_MENU_ITEMS, INITIAL_MENU_SCHEDULE } from '../data/previewData.js';
import { shiftIsoDays } from '../lib/menuWeek.js';

export function useMenuManagement({ isPreviewMode, weekStart }) {
  const [catalogItems, setCatalogItems] = useState(() => (isPreviewMode ? INITIAL_MENU_ITEMS : []));
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState('');
  const [scheduleSlots, setScheduleSlots] = useState(() => (isPreviewMode ? INITIAL_MENU_SCHEDULE : []));
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleError, setScheduleError] = useState('');

  const loadCatalog = useCallback(async () => {
    if (isPreviewMode) return;
    setCatalogLoading(true);
    setCatalogError('');
    try {
      const res = await api.getAdminMenus(true);
      setCatalogItems(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch (err) {
      setCatalogError(extractApiError(err, 'Gagal memuat katalog menu.'));
    } finally {
      setCatalogLoading(false);
    }
  }, [isPreviewMode]);

  const loadSchedule = useCallback(async (startIso) => {
    if (isPreviewMode || !startIso) return;
    setScheduleLoading(true);
    setScheduleError('');
    try {
      const res = await api.getMenuSchedule(startIso, shiftIsoDays(startIso, 6));
      setScheduleSlots(Array.isArray(res.data?.slots) ? res.data.slots : []);
    } catch (err) {
      setScheduleError(extractApiError(err, 'Gagal memuat jadwal menu mingguan.'));
    } finally {
      setScheduleLoading(false);
    }
  }, [isPreviewMode]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    loadSchedule(weekStart);
  }, [loadSchedule, weekStart]);

  const saveCatalogItem = useCallback(async (payload) => {
    if (isPreviewMode) {
      let saved;
      if (payload.id) {
        setCatalogItems((prev) => prev.map((it) => {
          if (it.id !== payload.id) return it;
          saved = { ...it, name: payload.name, category: payload.category, description: payload.description, allergens: payload.allergens };
          return saved;
        }));
        setScheduleSlots((prev) => prev.map((s) => (s.menu_item_id === payload.id ? { ...s, menu_item: saved } : s)));
      } else {
        saved = {
          id: `mi-mock-${Date.now()}`,
          code: null,
          name: payload.name,
          category: payload.category,
          description: payload.description,
          allergens: payload.allergens,
          default_photo_slot: null,
          has_photo: false,
          photo_url: null,
          is_active: true,
        };
        setCatalogItems((prev) => [saved, ...prev]);
      }
      return saved;
    }

    const res = payload.id
      ? await api.updateAdminMenu(payload.id, {
        name: payload.name,
        category: payload.category,
        description: payload.description,
        allergens: payload.allergens,
      })
      : await api.createAdminMenu({
        name: payload.name,
        category: payload.category,
        description: payload.description,
        allergens: payload.allergens,
      });
    const item = res.data?.item;
    await Promise.all([loadCatalog(), loadSchedule(weekStart)]);
    return item;
  }, [isPreviewMode, loadCatalog, loadSchedule, weekStart]);

  const uploadPhoto = useCallback(async (id, blob, mime) => {
    if (isPreviewMode) {
      const url = URL.createObjectURL(blob);
      setCatalogItems((prev) => prev.map((it) => (it.id === id ? { ...it, has_photo: true, photo_url: url } : it)));
      setScheduleSlots((prev) => prev.map((s) => (s.menu_item_id === id ? { ...s, menu_item: { ...s.menu_item, has_photo: true, photo_url: url } } : s)));
      return;
    }
    await api.uploadMenuPhoto(id, blob, mime);
    await Promise.all([loadCatalog(), loadSchedule(weekStart)]);
  }, [isPreviewMode, loadCatalog, loadSchedule, weekStart]);

  const deletePhoto = useCallback(async (id) => {
    if (isPreviewMode) {
      setCatalogItems((prev) => prev.map((it) => (it.id === id ? { ...it, has_photo: false, photo_url: null } : it)));
      setScheduleSlots((prev) => prev.map((s) => (s.menu_item_id === id ? { ...s, menu_item: { ...s.menu_item, has_photo: false, photo_url: null } } : s)));
      return;
    }
    await api.deleteMenuPhoto(id);
    await Promise.all([loadCatalog(), loadSchedule(weekStart)]);
  }, [isPreviewMode, loadCatalog, loadSchedule, weekStart]);

  const toggleArchive = useCallback(async (item, restore) => {
    if (isPreviewMode) {
      setCatalogItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, is_active: restore } : it)));
      return;
    }
    await api.updateAdminMenu(item.id, { is_active: restore });
    await Promise.all([loadCatalog(), loadSchedule(weekStart)]);
  }, [isPreviewMode, loadCatalog, loadSchedule, weekStart]);

  const assignSlot = useCallback(async (menuDate, session, menuItemId) => {
    if (isPreviewMode) {
      setScheduleSlots((prev) => {
        const rest = prev.filter((s) => !(s.menu_date === menuDate && s.session === session));
        if (!menuItemId) return rest;
        const found = catalogItems.find((it) => it.id === menuItemId);
        if (!found) return rest;
        return [...rest, { menu_date: menuDate, session, menu_item_id: menuItemId, menu_item: found }];
      });
      return;
    }
    const res = await api.putMenuSchedule({ menu_date: menuDate, session, menu_item_id: menuItemId });
    const updated = res.data?.slot;
    setScheduleSlots((prev) => {
      const rest = prev.filter((s) => !(s.menu_date === menuDate && s.session === session));
      return updated?.menu_item_id ? [...rest, updated] : rest;
    });
  }, [isPreviewMode, catalogItems]);

  const copyWeek = useCallback(async (targetWeekStart, overwrite) => {
    if (isPreviewMode) {
      setScheduleSlots((prev) => {
        const prevStart = shiftIsoDays(targetWeekStart, -7);
        const prevEnd = shiftIsoDays(targetWeekStart, -1);
        const targetEnd = shiftIsoDays(targetWeekStart, 6);
        const source = prev.filter((s) => s.menu_date >= prevStart && s.menu_date <= prevEnd && s.menu_item?.is_active !== false);
        const base = overwrite ? prev.filter((s) => !(s.menu_date >= targetWeekStart && s.menu_date <= targetEnd)) : [...prev];
        for (const s of source) {
          const nextDate = shiftIsoDays(s.menu_date, 7);
          const exists = base.some((b) => b.menu_date === nextDate && b.session === s.session);
          if (!exists) base.push({ ...s, menu_date: nextDate });
        }
        return base;
      });
      return;
    }
    const res = await api.copyMenuWeek({ target_week_start: targetWeekStart, overwrite });
    if (Array.isArray(res.data?.slots)) setScheduleSlots(res.data.slots);
  }, [isPreviewMode]);

  return {
    catalogItems,
    catalogLoading,
    catalogError,
    scheduleSlots,
    scheduleLoading,
    scheduleError,
    loadCatalog,
    loadSchedule,
    saveCatalogItem,
    uploadPhoto,
    deletePhoto,
    toggleArchive,
    assignSlot,
    copyWeek,
  };
}
