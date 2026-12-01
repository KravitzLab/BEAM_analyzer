// BEAM workflow pages and views that use the existing analysis pipeline.
let workspaceImportPending = false;

async function importWorkspaceFiles(input) {
  if (workspaceImportPending || !input.length) return;
  workspaceImportPending = true;
  refreshWorkspace();
  try {
    await upload($('appendUpload').checked, input);
  } finally {
    workspaceImportPending = false;
    refreshWorkspace();
  }
}

function setRecordingExclusion(row, excluded) {
  row.Exclude = excluded ? '1' : '0';
  const notes = String(row.Notes || '').split('; ').filter(note => note && note !== 'Manual exclusion');
  row.Notes = [...notes, ...(excluded ? ['Manual exclusion'] : [])].join('; ');
  applyTrim();
  renderKey();
  buildGroups();
  refreshQC();
}

function updateThemeButton() {
  const dark = document.documentElement.dataset.theme === 'dark';
  $('themeToggle').textContent = dark ? '☀' : '☾';
  $('themeToggle').title = dark ? 'Switch to light mode' : 'Switch to dark mode';
  $('themeToggle').setAttribute('aria-label', $('themeToggle').title);
}

function significantColor() {
  return document.documentElement.dataset.theme === 'dark' ? '#f0a2a2' : '#ac4949';
}

function refreshWorkspace() {
  const count = files.length;
  refreshDashboardButtons();
  for (const id of ['clearBtn', 'exportCombined', 'continueToKey', 'exportTrimmed', 'qcDownload', 'saveSession', 'appendUpload']) {
    $(id).disabled = !count || workspaceImportPending;
  }
  $('fileInput').disabled = workspaceImportPending;
  $('loadSampleData').disabled = workspaceImportPending;
  $('filesTable').hidden = !count;
  $('uploadSummary').textContent = count
    ? `${count} ${count === 1 ? 'recording' : 'recordings'} · ${files.reduce((total, file) => total + file.rows.length, 0).toLocaleString()} observations`
    : 'Choose BEAM recordings or load sample data to get started.';
  if ($('selection').classList.contains('active')) {
    const included = includedFiles();
    const retained = included.filter(file => trimmed(file).length).length;
    $('selectionSummary').textContent = count
      ? `${retained} of ${included.length} eligible recordings have data in the selected window.`
      : 'Upload recordings to see coverage and adjust the analysis window.';
    table('coverageTable', durationInfo());
  }
  if ($('quality').classList.contains('active')) {
    renderQCTable();
    const previous = $('qcRecording').value;
    opt('qcRecording', files.map(file => file.filename));
    if (files.some(file => file.filename === previous)) $('qcRecording').value = previous;
    $('qcRecording').disabled = !count;
    renderQCPreview();
  }
}

function refreshDashboardButtons() {
  for (const id of ['downloadDashboard', 'downloadDashboardSVG']) $(id).disabled = dashboardBusy || !dashboardPlotIds.length;
  $('downloadDashboardData').disabled = dashboardBusy || !metrics.length;
  $('statsDownload').disabled = dashboardBusy || !statsCSV.length || !metrics.length;
}

function renderQCTable() {
  for (const row of $('qcTable').querySelectorAll('tbody tr')) {
    if (row.cells[0].querySelector('button')) continue;
    const filename = row.cells[0].textContent;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'qc-recording-link';
    button.textContent = filename;
    button.onclick = () => {
      $('qcRecording').value = filename;
      renderQCPreview();
    };
    row.cells[0].replaceChildren(button);
    row.dataset.excluded = isExcluded(filename);
  }
}

function renderQCPreview() {
  const graph = $('qcPlot');
  const recording = files.find(file => file.filename === $('qcRecording').value);
  const row = key.find(meta => meta.filename === recording?.filename);
  const ambiguous = row?.match_status === 'Ambiguous';
  $('qcExclude').checked = Boolean(recording && isExcluded(recording.filename));
  $('qcExclude').disabled = !row || ambiguous;
  $('qcRecordingStatus').textContent = ambiguous ? 'Resolve the ambiguous match in Upload Key.' : '';
  graph.hidden = !recording || typeof Plotly === 'undefined';
  if (graph.hidden) return;
  const column = activityCol();
  const scale = column ? activityMultiplier(column, recording) : 1;
  const retained = trimmed(recording);
  const retainedRows = new Set(retained);
  const bins = new Map();
  for (const row of recording.rows) {
    const hour = Math.floor(+row.dt / 3600000);
    if (!bins.has(hour)) bins.set(hour, {total: 0, count: 0, retainedTotal: 0, retainedCount: 0});
    const bin = bins.get(hour);
    const value = num(row.data[column]) * scale;
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      bin.total += value;
      bin.count++;
      if (retainedRows.has(row)) {
        bin.retainedTotal += value;
        bin.retainedCount++;
      }
    }
  }
  const x = [], all = [], selected = [];
  let previous;
  for (const [hour, bin] of bins) {
    if (previous !== undefined && hour > previous + 1) {
      x.push(new Date((previous + 1) * 3600000));
      all.push(null);
      selected.push(null);
    }
    const mean = bin.count ? bin.total / bin.count : null;
    x.push(new Date(hour * 3600000));
    all.push(mean);
    selected.push(bin.retainedCount ? bin.retainedTotal / bin.retainedCount : null);
    previous = hour;
  }
  const traces = [
    {x, y: all, mode: 'lines+markers', name: 'Full recording', line: {color: '#8795a7'}, marker: {size: 3}},
    {x, y: selected, mode: 'lines+markers', name: 'Selected hours', line: {color: '#38ad86'}, marker: {size: 3}}
  ];
  Plotly.react(graph, traces, themedLayout(layoutBase('Recording time', 'Hourly activity (%)', {
    showlegend: true, legend: {orientation: 'h', y: 1.15},
    annotations: all.some(Number.isFinite) ? [] : [{
      text: 'No valid activity values', x: .5, y: .5, xref: 'paper', yref: 'paper', showarrow: false
    }]
  })), {responsive: true, displaylogo: false, displayModeBar: false});
}

function buildViewSpecs(view) {
  if (view === 'Circadian') {
    return [
      ['24-hour activity (95% CI)', () => miniTimeseries('rolled')],
      ['Multi-day activity (95% CI)', () => miniTimeseries('multi')],
      ...['Light_activity', 'Dark_activity', 'Dark_light_ratio', 'Interdaily_stability',
        'Intradaily_variability', 'Relative_amplitude', 'Amplitude_z', 'Acrophase_ZT_signed', 'Cosinor_R2']
        .filter(metric => availableMetrics().includes(metric))
        .map(metric => [metricLabel(metric), () => miniMetric(metric, metricLabel(metric))])
    ];
  }
  if (view === 'Correlations') {
    updateCorrelationControls();
    return [['Metric correlation', correlationPlot]];
  }
  return availableMetrics().filter(metric => chosenMetrics.has(metric))
    .map(metric => [metricLabel(metric), () => miniMetric(metric, metricLabel(metric))]);
}

function updateCorrelationControls() {
  const available = [...availableMetrics(), ...numericMetadataColumns()];
  for (const [id, preferred] of [['correlationX', 'Mean_activity'], ['correlationY', 'Dark_light_ratio']]) {
    const menu = $(id);
    const previous = menu.value;
    menu.replaceChildren(...available.map(metric => new Option(metricLabel(metric), metric)));
    const alternative = available.find(metric => id === 'correlationX' || metric !== $('correlationX').value);
    menu.value = available.includes(previous) ? previous : available.includes(preferred) ? preferred : alternative || '';
    menu.disabled = !available.length;
  }
}

function resetCorrelationControls() {
  for (const id of ['correlationX', 'correlationY']) $(id).disabled = true;
  $('correlationResult').textContent = '';
}

function numericMetadataColumns() {
  const excluded = new Set(['filename', 'Mouse_ID', 'device_id', 'Exclude', 'Notes', 'match_status']);
  const candidates = new Set(key.flatMap(Object.keys));
  return [...candidates].filter(column => {
    if (excluded.has(column)) return false;
    const values = metrics.map(row => row[column]).filter(value => String(value ?? '').trim());
    return values.length > 0 && values.every(value => typeof value === 'string' && Number.isFinite(Number(value)));
  });
}

function correlationPlot() {
  const xMetric = $('correlationX').value, yMetric = $('correlationY').value;
  const metadata = numericMetadataColumns();
  const source = metrics.map(row => {
    const numeric = {};
    for (const column of [xMetric, yMetric]) {
      if (metadata.includes(column)) numeric[column] = String(row[column] ?? '').trim() ? Number(row[column]) : NaN;
    }
    return {...row, ...numeric};
  });
  const rows = statisticalMetrics(source).filter(row => Number.isFinite(row[xMetric]) && Number.isFinite(row[yMetric]));
  const traces = [];
  const layout = layoutBase(metricLabel(xMetric), metricLabel(yMetric), {showlegend: true, legend: {orientation: 'h', y: 1.14}});
  const observed = new Map();
  for (const row of rows) {
    const group = groupFor(row);
    if (!observed.has(group)) observed.set(group, []);
    observed.get(group).push(row);
  }
  for (const [group, groupRows] of observed) {
    traces.push({
      x: groupRows.map(row => row[xMetric]), y: groupRows.map(row => row[yMetric]),
      text: groupRows.map(row => escapeHtml(row.filename)), mode: 'markers', name: group,
      marker: {color: groupColors[group], size: 8},
      hovertemplate: '%{text}<br>X = %{x:.4g}<br>Y = %{y:.4g}<extra>%{fullData.name}</extra>'
    });
  }
  const message = $('correlationResult');
  if (xMetric === yMetric || rows.length < 3) {
    message.textContent = xMetric && xMetric === yMetric ? 'Choose two different metrics.' : 'At least three paired values are needed for a fit.';
    return {traces, layout};
  }
  const xs = rows.map(row => row[xMetric]), ys = rows.map(row => row[yMetric]);
  const xMean = meanValid(xs), yMean = meanValid(ys);
  const xx = xs.reduce((sum, x) => sum + (x - xMean) ** 2, 0);
  const yy = ys.reduce((sum, y) => sum + (y - yMean) ** 2, 0);
  if (!xx || !yy) {
    message.textContent = 'A fit requires variation in both metrics.';
    return {traces, layout};
  }
  const xy = xs.reduce((sum, x, i) => sum + (x - xMean) * (ys[i] - yMean), 0);
  const r = Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)));
  const p = Math.abs(r) === 1 ? 0 : ibeta((rows.length - 2) / 2, .5, 1 - r * r);
  const extent = xs.reduce(([min, max], x) => [Math.min(min, x), Math.max(max, x)], [Infinity, -Infinity]);
  traces.push({x: extent, y: extent.map(x => yMean + xy / xx * (x - xMean)), mode: 'lines',
    name: 'Pooled linear fit', line: {color: '#7e8997', dash: 'dash'}, hoverinfo: 'skip'});
  message.textContent = `Pooled fit · n = ${rows.length} · r = ${r.toFixed(3)} · R² = ${(r*r).toFixed(3)} · ${p < .0001 ? 'p < 0.0001' : `p = ${p.toFixed(4)}`}`;
  return {traces, layout};
}

function initWorkspace() {
  updateThemeButton();
  $('continueToKey').onclick = () => jump('keyPanel');
  $('qcRecording').onchange = renderQCPreview;
  $('qcExclude').onchange = event => {
    const row = key.find(meta => meta.filename === $('qcRecording').value);
    if (row) setRecordingExclusion(row, event.target.checked);
  };
  for (const id of ['correlationX', 'correlationY']) $(id).onchange = generateDashboard;
  setupDropZone($('beamDropZone'), importWorkspaceFiles);
  setupDropZone($('keyDropZone'), importKeyFiles);
  refreshWorkspace();
}

function setupDropZone(zone, importFiles) {
  zone.addEventListener('dragover', event => {
    event.preventDefault();
    zone.classList.add('drag-over');
  });
  zone.addEventListener('dragleave', event => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove('drag-over');
  });
  zone.addEventListener('drop', async event => {
    event.preventDefault();
    zone.classList.remove('drag-over');
    await importFiles([...event.dataTransfer.files]);
  });
}
