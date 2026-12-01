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
  generateDashboard();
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

function renderExclusions(listId, countId) {
  const list = $(listId);
  const activeFilename = list.contains(document.activeElement) ? document.activeElement.dataset.filename : null;
  const records = new Map(key.map(row => [row.filename, row]));
  let excludedCount = 0;
  let focusTarget;
  const labels = files.map(file => {
    const row = records.get(file.filename);
    const ambiguous = row?.match_status === 'Ambiguous';
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.filename = file.filename;
    box.checked = keyExcluded(row) || ambiguous;
    box.disabled = !row || ambiguous;
    if (box.checked) excludedCount++;
    if (file.filename === activeFilename) focusTarget = box;
    if (ambiguous) label.title = 'Resolve the ambiguous match in Upload Key.';
    box.onchange = () => setRecordingExclusion(row, box.checked);
    label.append(box, stem(file.filename));
    return label;
  });
  $(countId).textContent = `Excluded (${excludedCount})`;
  const scrollTop = list.scrollTop;
  list.replaceChildren(...labels);
  list.scrollTop = scrollTop;
  focusTarget?.focus({preventScroll: true});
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
  if ($('plots').classList.contains('active')) renderExclusions('analysisExclusions', 'analysisExclusionCount');
  if ($('quality').classList.contains('active')) {
    renderExclusions('qcExclusions', 'qcExclusionCount');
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

function renderCircadianDashboard() {
  refreshMetricPicker();
  const metricsToPlot = availableMetrics().filter(metric => chosenMetrics.has(metric));
  const panels = [
    ['24-hour activity (95% CI)', () => miniTimeseries('rolled')],
    ['Multi-day activity (95% CI)', () => miniTimeseries('multi')],
    ...metricsToPlot.map(metric => [metricLabel(metric), () => miniMetric(metric, metricLabel(metric))])
  ];
  $('dashboardGrid').innerHTML = panels.map(([title], index) =>
    `<div class="mini-card"><h3>${escapeHtml(title)}</h3><div class="mini-plot tinyPlot" id="dashboardPlot${index}"></div></div>`
  ).join('');
  return panels.map(([, render]) => render);
}

let correlationMetrics = null;

function resetCorrelationPicker() {
  $('correlationPicker').replaceChildren();
  $('correlationSummary').textContent = '';
}

function renderCorrelationMatrix() {
  const numericMetadata = numericMetadataColumns();
  const available = [...availableMetrics(), ...numericMetadata];
  const defaults = ['Mean_activity', 'Dark_light_ratio', 'Inactive_percent', 'Relative_amplitude'];
  const selection = correlationMetrics ?? new Set([...defaults.filter(metric => available.includes(metric)),
    ...available.filter(metric => !defaults.includes(metric))].slice(0, 4));
  const picker = $('correlationPicker');
  picker.replaceChildren(...available.map(metric => {
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = selection.has(metric);
    box.onchange = () => {
      correlationMetrics = selection;
      if (box.checked) correlationMetrics.add(metric);
      else correlationMetrics.delete(metric);
      generateDashboard();
    };
    label.append(box, ' ' + metricLabel(metric));
    return label;
  }));
  const picked = available.filter(metric => selection.has(metric));
  const grid = $('dashboardGrid');
  grid.style.setProperty('--correlation-columns', picked.length);
  grid.replaceChildren();
  if (picked.length < 2) {
    $('correlationSummary').textContent = 'Select at least two metrics in the sidebar.';
    return [];
  }
  const unit = statUnit === 'Mouse' ? 'mouse' : 'recording';
  $('correlationSummary').textContent =
    `One point per ${unit}. Fits and Pearson p-values pool groups. BH adjusts across the displayed pairs. Each pair omits missing values.`;

  const selectedMetadata = numericMetadata.filter(metric => selection.has(metric));
  const source = metrics.map(row => {
    const values = { ...row };
    for (const metric of selectedMetadata) {
      values[metric] = String(row[metric] ?? '').trim() ? Number(row[metric]) : NaN;
    }
    return values;
  });
  const observations = statisticalMetrics(source);
  const pairs = [];
  for (const [rowIndex, yMetric] of picked.entries()) {
    for (const [columnIndex, xMetric] of picked.slice(0, rowIndex).entries()) {
      const valid = observations.filter(row => Number.isFinite(row[xMetric]) && Number.isFinite(row[yMetric]));
      pairs.push({rowIndex, columnIndex, xMetric, yMetric, valid, fit: correlationFit(valid, xMetric, yMetric)});
    }
  }
  const adjusted = bh(pairs.map(({fit}) => fit?.p ?? NaN));
  for (const [index, metric] of picked.entries()) {
    const label = document.createElement('div');
    label.className = 'correlation-diagonal';
    label.style.gridArea = `${index + 1} / ${index + 1}`;
    label.textContent = metricLabel(metric);
    grid.append(label);
  }
  return pairs.map((pair, index) => {
    const cell = document.createElement('div');
    cell.className = 'mini-card correlation-cell';
    cell.style.gridArea = `${pair.rowIndex + 1} / ${pair.columnIndex + 1}`;
    cell.id = 'dashboardPlot' + index;
    grid.append(cell);
    return () => correlationPlot(pair, adjusted[index]);
  });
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

function correlationFit(rows, xMetric, yMetric) {
  if (rows.length < 3) return null;
  const xs = rows.map(row => row[xMetric]), ys = rows.map(row => row[yMetric]);
  const xMean = meanValid(xs), yMean = meanValid(ys);
  const xx = xs.reduce((sum, x) => sum + (x - xMean) ** 2, 0);
  const yy = ys.reduce((sum, y) => sum + (y - yMean) ** 2, 0);
  if (!xx || !yy) return null;
  const xy = xs.reduce((sum, x, i) => sum + (x - xMean) * (ys[i] - yMean), 0);
  const r = Math.max(-1, Math.min(1, xy / Math.sqrt(xx * yy)));
  const p = ibeta((rows.length - 2) / 2, .5, 1 - r * r);
  const extent = xs.reduce(([min, max], x) => [Math.min(min, x), Math.max(max, x)], [Infinity, -Infinity]);
  return { r2: r*r, p, x: extent, y: extent.map(x => yMean + xy / xx * (x - xMean)) };
}

function correlationPlot({xMetric, yMetric, valid, fit}, adjusted) {
  const observed = new Map();
  for (const row of valid) {
    const group = groupFor(row);
    if (!observed.has(group)) observed.set(group, []);
    observed.get(group).push(row);
  }
  const traces = [...observed].map(([group, rows]) => ({
    x: rows.map(row => row[xMetric]), y: rows.map(row => row[yMetric]),
    text: rows.map(row => escapeHtml(row.filename)), mode: 'markers', name: group,
    marker: {color: groupColors[group], size: 7, opacity: .7},
    hovertemplate: '%{text}<br>X = %{x:.4g}<br>Y = %{y:.4g}<extra>%{fullData.name}</extra>'
  }));
  if (fit) traces.push({x: fit.x, y: fit.y, mode: 'lines',
    name: 'Pooled linear fit', line: {color: '#8795a7', width: 1.5}, hoverinfo: 'skip'});
  const pLabel = p => p < .001 ? '< 0.001' : '= ' + p.toFixed(3);
  const title = fit
    ? `R² = ${fit.r2.toFixed(3)} · n = ${valid.length}<br>p ${pLabel(fit.p)} · BH ${pLabel(adjusted)}`
    : `Fit unavailable · n = ${valid.length}`;
  const layout = miniLayout(metricLabel(xMetric), metricLabel(yMetric), {
    title: {text: title, font: {size: 11}},
    margin: {l: 52, r: 14, t: 50, b: 46},
    showlegend: false
  });
  layout.xaxis.automargin = true;
  layout.yaxis.automargin = true;
  return {traces, layout};
}

function initWorkspace() {
  updateThemeButton();
  $('continueToKey').onclick = () => jump('keyPanel');
  $('qcRecording').onchange = renderQCPreview;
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
