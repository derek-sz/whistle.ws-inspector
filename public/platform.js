'use strict';

(async function platformUi() {
  const projects = document.querySelector('#projects'); const notice = document.querySelector('#notice'); let token = '';
  async function api(path, options = {}) { const response = await fetch(`/api/v1${path}`, { ...options, headers: { authorization: `Bearer ${token}`, ...(options.headers || {}) } }); const body = await response.json(); if (!response.ok) throw new Error(body.error?.message || body.error?.code || `HTTP ${response.status}`); return body; }
  function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]); }
  function metric(label, value) { return `<div><span class="muted">${label}</span><strong>${Number(value || 0).toLocaleString()}</strong></div>`; }
  function render(items) {
    projects.innerHTML = '';
    for (const project of items) {
      const card = document.createElement('article'); card.className = 'card';
      const m = project.metrics; const endpoints = project.address?.endpoints?.map(escapeHtml).join('<br>') || 'Not listening';
      card.innerHTML = `<div class="row"><h2>${escapeHtml(project.name)}</h2><span>${escapeHtml(project.logicType)}</span><span class="status ${escapeHtml(project.status)}">${escapeHtml(project.status)}</span></div><p class="muted">${endpoints}</p><div class="metric">${metric('clients', project.connections)}${metric('frames', m.framesSent)}${metric('bytes', m.bytesSent)}${metric('backpressure', m.backpressure)}${metric('errors', m.errors)}${metric('skipped ticks', m.skippedTicks)}</div><div class="row actions"></div><details><summary>Metrics</summary><pre>${escapeHtml(JSON.stringify(m, null, 2))}</pre></details><details><summary>Connections</summary><pre class="connections">Select to load</pre></details>`;
      const actions = card.querySelector('.actions');
      for (const action of ['start', 'pause', 'resume', 'stop', 'reload']) { const button = document.createElement('button'); button.textContent = action; button.onclick = async () => { try { await api(`/projects/${encodeURIComponent(project.id)}/${action}`, { method: 'POST' }); await refresh(); } catch (error) { notice.textContent = error.message; notice.className = 'error'; } }; actions.append(button); }
      card.querySelector('details:last-child').ontoggle = async (event) => { if (!event.currentTarget.open) return; const body = await api(`/projects/${encodeURIComponent(project.id)}/connections`); card.querySelector('.connections').textContent = JSON.stringify(body.connections, null, 2); };
      projects.append(card);
    }
  }
  async function refresh() { try { const body = await api('/projects'); render(body.projects); notice.textContent = `Updated ${new Date().toLocaleTimeString()}`; notice.className = 'muted'; } catch (error) { notice.textContent = error.message; notice.className = 'error'; } }
  token = (await fetch('/api/v1/access').then((response) => response.json())).token; document.querySelector('#refresh').onclick = refresh; await refresh(); setInterval(refresh, 2000);
}());
