/* =========================================================
 * 资源库数据层：增删查、分类统计、筛选
 * 由 legacy/split.mjs 从原 app.js 按行切分而来，函数体未改写
 * =======================================================*/
import { RES_CATS, RES_CAT_MAP } from '../core/config.js';
import { uid } from '../core/util.js';
import { state, ui, save } from '../core/store.js';

function addResource(r) {
  var item = {
    id: uid('r'),
    title: String(r.title || '').trim() || '未命名资源',
    url: String(r.url || '').trim(),
    cat: RES_CAT_MAP[r.cat] ? r.cat : 'other',
    note: String(r.note || '').trim(),
    createdAt: Date.now()
  };
  state.resources.unshift(item);
  if (!save()) return null;
  return item;
}

function findResource(id) {
  for (var i = 0; i < state.resources.length; i++) if (state.resources[i].id === id) return state.resources[i];
  return null;
}

function resourceHost(u) {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_e) { return u || ''; }
}

function isLocalRes(r) { return r && r.cat === 'local'; }

function libraryStats() {
  var by = {};
  RES_CATS.forEach(function (c) { by[c.v] = 0; });
  state.resources.forEach(function (r) { by[r.cat] = (by[r.cat] || 0) + 1; });
  return { total: state.resources.length, by: by };
}

function filteredResources() {
  var q = ui.libQuery.trim().toLowerCase();
  return state.resources.filter(function (r) {
    if (ui.libCat !== 'all' && r.cat !== ui.libCat) return false;
    if (!q) return true;
    return (r.title || '').toLowerCase().indexOf(q) >= 0 ||
      (r.note || '').toLowerCase().indexOf(q) >= 0 ||
      (r.url || '').toLowerCase().indexOf(q) >= 0;
  });
}
export {
  addResource, findResource, resourceHost, isLocalRes,
  libraryStats, filteredResources
};
