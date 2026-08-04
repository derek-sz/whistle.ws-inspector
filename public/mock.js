'use strict';

(async function activeMockUi() {
  const $ = (selector) => document.querySelector(selector);
  const state = { token: '', connections: [], selectedConnection: null, scenarioId: null, runs: [] };
  const example = {
    apiVersion: 'ws-inspector.io/mock/v1alpha1', kind: 'WebSocketMockScenario',
    metadata: { name: 'subscription-reply' },
    spec: {
      target: { url: { regex: '^wss://stream\\.example\\.test/socket$' } }, mode: 'augment', seed: 42,
      codecs: { json: { frame: 'text', encode: [{ type: 'json' }] } }, profiles: {}, fixtures: {}, initialState: { replies: 0 },
      flows: [{ id: 'reply', on: 'frame.client', when: { eq: [{ path: 'frame.data.type' }, { const: 'subscribe' }] }, do: [{ increment: { path: 'state.replies', by: { const: 1 } } }, { emit: { direction: 'server-to-client', codec: 'json', data: { object: { type: { const: 'subscribed' }, replies: { path: 'state.replies' }, sequence: { sequence: 'reply' } } } } }] }]
    }
  };
  $('#scenario').value = JSON.stringify(example, null, 2);
  const status = (value, error = false) => { $('#status').textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2); $('#status').classList.toggle('danger', error); };
  async function api(path, options = {}) {
    const response = await fetch(`api/v1/mock${path}`, { ...options, headers: { authorization: `Bearer ${state.token}`, 'content-type': 'application/json', ...(options.headers || {}) } });
    const body = response.status === 204 ? null : await response.json();
    if (!response.ok) throw new Error(body?.error?.message || body?.issues?.map((item) => `${item.path}: ${item.message}`).join('\n') || `Request failed (${response.status})`);
    return body;
  }
  function documentValue() { try { return JSON.parse($('#scenario').value); } catch (error) { throw new Error(`Invalid JSON: ${error.message}`); } }
  async function saveScenario() {
    const path = state.scenarioId ? `/scenarios/${encodeURIComponent(state.scenarioId)}` : '/scenarios';
    const saved = await api(path, { method: state.scenarioId ? 'PUT' : 'POST', body: JSON.stringify(documentValue()) });
    state.scenarioId = saved.id; return saved;
  }
  function renderConnections() {
    $('#connections').innerHTML = state.connections.length ? '' : '<div class="muted">Waiting for matched connections…</div>';
    for (const connection of state.connections) {
      const card = document.createElement('button'); card.className = `card${state.selectedConnection === connection.id ? ' selected' : ''}`; card.style.width = '100%'; card.style.textAlign = 'left';
      card.textContent = `${connection.url}\n${connection.id} · ${JSON.stringify(connection.directions)}`;
      card.onclick = () => { state.selectedConnection = connection.id; renderConnections(); };
      $('#connections').append(card);
    }
  }
  function renderRuns() {
    $('#runs').innerHTML = state.runs.length ? '' : '<div class="muted">No runs.</div>';
    for (const run of state.runs) {
      const card = document.createElement('div'); card.className = 'card';
      card.innerHTML = `<strong>${run.status}</strong> · ${run.id}<div class="metrics">${JSON.stringify(run.metrics, null, 2)}</div>`;
      for (const action of ['pause', 'resume', 'stop']) { const button = document.createElement('button'); button.textContent = action; button.onclick = async () => { try { await api(`/runs/${encodeURIComponent(run.id)}/${action}`, { method: 'POST' }); await refresh(); } catch (error) { status(error.message, true); } }; card.append(button); }
      $('#runs').append(card);
    }
  }
  async function refresh() {
    const [connections, runs] = await Promise.all([api('/connections'), api('/runs')]); state.connections = connections.connections; state.runs = runs.runs;
    if (!state.selectedConnection && state.connections[0]) state.selectedConnection = state.connections[0].id;
    renderConnections(); renderRuns();
  }
  try {
    const access = await fetch('api/v1/access', { cache: 'no-store' }).then((response) => response.json()); state.token = access.token;
    const capabilities = await api('/capabilities'); if (!capabilities.enabled) throw new Error('Active mock runtime is disabled.');
    status(`Ready. Configure an allowlisted Whistle rule such as: ${capabilities.rule}`); await refresh(); setInterval(() => refresh().catch(() => {}), 1000);
  } catch (error) { status(error.message, true); }
  $('#refresh').onclick = () => refresh().catch((error) => status(error.message, true));
  $('#validate').onclick = async () => { try { status(await api('/scenarios/validate', { method: 'POST', body: JSON.stringify(documentValue()) })); } catch (error) { status(error.message, true); } };
  $('#save').onclick = async () => { try { status(await saveScenario()); } catch (error) { status(error.message, true); } };
  $('#start').onclick = async () => { try { if (!state.scenarioId) await saveScenario(); if (!state.selectedConnection) throw new Error('Select an active connection.'); status(await api('/runs', { method: 'POST', body: JSON.stringify({ scenarioId: state.scenarioId, connectionId: state.selectedConnection }) })); await refresh(); } catch (error) { status(error.message, true); } };
  $('#inject').onclick = async () => { try { if (!state.selectedConnection) throw new Error('Select an active connection.'); const encoding = $('#encoding').value; const raw = $('#payload').value; const data = encoding === 'json' ? JSON.parse(raw) : raw; status(await api(`/connections/${encodeURIComponent(state.selectedConnection)}/inject`, { method: 'POST', body: JSON.stringify({ direction: $('#direction').value, encoding, data }) })); } catch (error) { status(error.message, true); } };
}());
