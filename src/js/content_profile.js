var problems = new Map();
var ratings = new Map();
var tags = new Map();
var ratingChartLabel = [];
var ratingChartData = [];
var ratingChartBackgroundColor = [];
var tagChartLabel = [];
var tagChartData = [];

var dailyStatsState = null;
var dailyChartInstance = null;
var tagRadarChartInstance = null;
var selectedDailyRangeDays = 30;
var profileRating = null;
var goalConfig = { targetCount: 2, minRating: 0 };
var pendingUpsolvesList = [];
var showAllUpsolves = false;
var currentProfileId = '';

const GOAL_STORAGE_KEY = 'cfa_daily_goal_config';

ratings[Symbol.iterator] = function* () {
  yield* [...ratings.entries()].sort((a, b) => {
    if (a[0] < b[0]) {
      return -1;
    } else if (a[0] > b[0]) {
      return 1;
    }
    return 0;
  });
};

tags[Symbol.iterator] = function* () {
  yield* [...tags.entries()].sort((a, b) => {
    if (a[1] < b[1]) {
      return 1;
    } else if (a[1] > b[1]) {
      return -1;
    }
    return 0;
  });
};

// Material Design 400 light
const colorArray = [
  '#ff867c', '#ff77a9', '#df78ef', '#b085f5', '#8e99f3', '#80d6ff',
  '#73e8ff', '#6ff9ff', '#64d8cb', '#98ee99', '#cfff95', '#ffff89',
  '#ffff8b', '#fffd61', '#ffd95b', '#ffa270',
];

chrome.runtime.sendMessage({ todo: 'appendHTML' }, function (response) {
  if (!response || !response.htmlResponse) {
    console.error('CF Analytics: Failed to load analytics template.');
    return;
  }

  $('#pageContent').append(response.htmlResponse);
  bindDailyRangeButtons();
  bindDailyGoalControls();
  bindUpsolveToggle();
  loadDailyGoalConfig();

  profileRating = extractProfileRatingFromDom();
  currentProfileId = getProfileIdFromUrl(window.location.href);

  if (!currentProfileId) {
    setAllErrorStates('Could not determine Codeforces handle from URL.');
    return;
  }

  fetchProfileSubmissions(currentProfileId, 0);
});

function extractProfileRatingFromDom() {
  try {
    const ratingLi = $('.info li').filter(function () {
      return $(this).text().indexOf('Contest rating:') !== -1;
    }).first();
    if (ratingLi.length) {
      const ratingText = ratingLi.find('span').first().text().trim();
      const parsed = Number(ratingText);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
  } catch (_err) {
    // Ignore DOM parsing errors
  }
  return null;
}

function fetchProfileSubmissions(profileId, retryCount) {
  const encodedHandle = encodeURIComponent(profileId);
  if (retryCount === 0) {
    $('#cfa_daily_status').removeClass('cfa-error').text('Fetching Codeforces submissions...');
  }

  $.get(`https://codeforces.com/api/user.status?handle=${encodedHandle}`)
    .done(function (data) {
      if (data && data.status === 'OK' && Array.isArray(data.result)) {
        renderAllAnalytics(data.result);
      } else {
        const comment = data && data.comment ? data.comment : 'Unexpected API response';
        if (retryCount < 1 && /limit/i.test(comment)) {
          scheduleRetry(profileId, retryCount, 'Codeforces API rate-limited. Retrying in 2s...');
          return;
        }
        setAllErrorStates(`Failed to load submissions (${comment}).`, true);
      }
    })
    .fail(function (jqXHR, textStatus) {
      let apiComment = '';
      if (jqXHR && jqXHR.responseJSON && jqXHR.responseJSON.comment) {
        apiComment = jqXHR.responseJSON.comment;
      } else if (jqXHR && jqXHR.responseText) {
        try {
          const parsed = JSON.parse(jqXHR.responseText);
          if (parsed && parsed.comment) {
            apiComment = parsed.comment;
          }
        } catch (_err) {
          // Ignore non-JSON error body
        }
      }

      const status = jqXHR && jqXHR.status ? jqXHR.status : textStatus;
      console.error('CF Analytics API error:', status, apiComment);

      if (retryCount < 1 && (jqXHR.status === 400 || jqXHR.status === 429 || jqXHR.status === 503 || /limit/i.test(apiComment))) {
        scheduleRetry(profileId, retryCount, 'Codeforces API busy / rate-limited. Retrying in 2.5s...');
        return;
      }

      const reason = apiComment ? `${apiComment} (HTTP ${status})` : `HTTP ${status}`;
      setAllErrorStates(`Could not fetch Codeforces submissions: ${reason}.`, true);
    });
}

function scheduleRetry(profileId, retryCount, message) {
  $('#cfa_daily_status').removeClass('cfa-error').text(message);
  $('#cfa_target_band_badge').text('Retrying...');
  $('#cfa_upsolve_count').text('Retrying...');
  setTimeout(function () {
    fetchProfileSubmissions(profileId, retryCount + 1);
  }, 2500);
}

function setAllErrorStates(message, allowRetry) {
  const statusEl = $('#cfa_daily_status').addClass('cfa-error').empty().text(message);
  if (allowRetry && currentProfileId) {
    statusEl.append(' ');
    const retryBtn = $('<button>', {
      type: 'button',
      class: 'cfa-range-btn',
      text: 'Retry',
    }).on('click', function () {
      fetchProfileSubmissions(currentProfileId, 0);
    });
    statusEl.append(retryBtn);
  }

  $('#cfa_goal_progress_text').text('Unavailable');
  $('#cfa_target_band_badge').text('Unavailable');
  $('#cfa_radar_subtitle').addClass('cfa-error').text(message);
  $('#cfa_upsolve_count').text('Unavailable');
  $('#cfa_upsolve_subtitle').addClass('cfa-error').text(message);
  $('#unsolved_count').text('Failed to load');
}

function renderAllAnalytics(resultArr) {
  // Reset state in case of retry
  problems = new Map();
  ratings = new Map();
  tags = new Map();
  ratingChartLabel = [];
  ratingChartData = [];
  ratingChartBackgroundColor = [];
  tagChartLabel = [];
  tagChartData = [];
  $('#unsolved_list').empty();
  $('#legend_unordered_list').empty();

  const steps = [
    ['processData', () => processData(resultArr)],
    ['dailyStats', () => renderDailyStatsSection(resultArr)],
    ['dailyGoal', () => renderDailyGoalProgress()],
    ['tagRadar', () => renderTagRadarSection()],
    ['pendingUpsolves', () => renderPendingUpsolvesSection(resultArr)],
    ['problemRatingChart', () => createProblemRatingChart()],
    ['tagChart', () => createTagChart()],
  ];

  for (let i = 0; i < steps.length; i++) {
    const [stepName, fn] = steps[i];
    try {
      fn();
    } catch (err) {
      console.error(`CF Analytics error in ${stepName}:`, err);
      if (stepName === 'tagRadar') {
        $('#cfa_target_band_badge').text('Error');
        $('#cfa_radar_subtitle').addClass('cfa-error').text(`Failed to render tag radar: ${err.message}`);
      } else if (stepName === 'pendingUpsolves') {
        $('#cfa_upsolve_count').text('Error');
        $('#cfa_upsolve_subtitle').addClass('cfa-error').text(`Failed to render upsolves: ${err.message}`);
      } else if (stepName === 'dailyStats') {
        showDailyError(`Failed to render daily stats: ${err.message}`);
      }
    }
  }
}

function getProfileIdFromUrl(url) {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    const profileIndex = parts.indexOf('profile');
    if (profileIndex !== -1 && parts[profileIndex + 1]) {
      return decodeURIComponent(parts[profileIndex + 1]);
    }
    return parts.length > 0 ? decodeURIComponent(parts[parts.length - 1]) : '';
  } catch (_err) {
    const clean = String(url || '').split('#')[0].split('?')[0].replace(/\/+$/, '');
    const parts = clean.split('/').filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1] : '';
  }
}

function loadDailyGoalConfig() {
  const applyConfig = function (cfg) {
    if (!cfg || typeof cfg !== 'object') {
      return;
    }
    goalConfig = {
      targetCount: Math.max(1, Math.min(50, Number(cfg.targetCount) || 2)),
      minRating: cfg.minRating === 'auto' ? 'auto' : Math.max(0, Number(cfg.minRating) || 0),
    };
    $('#cfa_goal_count_input').val(goalConfig.targetCount);
    $('#cfa_goal_rating_select').val(String(goalConfig.minRating));
    if (dailyStatsState) {
      renderDailyGoalProgress();
    }
  };

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get([GOAL_STORAGE_KEY], function (items) {
      if (items && items[GOAL_STORAGE_KEY]) {
        applyConfig(items[GOAL_STORAGE_KEY]);
      }
    });
    return;
  }

  try {
    const raw = localStorage.getItem(GOAL_STORAGE_KEY);
    if (raw) {
      applyConfig(JSON.parse(raw));
    }
  } catch (_err) {
    // Ignore storage read errors
  }
}

function saveDailyGoalConfig(newConfig) {
  goalConfig = newConfig;
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.set({ [GOAL_STORAGE_KEY]: newConfig });
  } else {
    try {
      localStorage.setItem(GOAL_STORAGE_KEY, JSON.stringify(newConfig));
    } catch (_err) {
      // Ignore storage write errors
    }
  }
}

function bindDailyGoalControls() {
  $('#cfa_goal_save_btn').on('click', function () {
    const rawCount = Number($('#cfa_goal_count_input').val());
    const targetCount = Math.max(1, Math.min(50, Number.isFinite(rawCount) ? Math.round(rawCount) : 2));
    const rawRating = $('#cfa_goal_rating_select').val();
    const minRating = rawRating === 'auto' ? 'auto' : Math.max(0, Number(rawRating) || 0);

    $('#cfa_goal_count_input').val(targetCount);
    saveDailyGoalConfig({ targetCount, minRating });
    if (dailyStatsState) {
      renderDailyGoalProgress();
    }
  });
}

function renderDailyGoalProgress() {
  if (!dailyStatsState || !window.CFAnalyticsDaily) {
    return;
  }

  const progress = window.CFAnalyticsDaily.computeDailyGoalProgress(
    dailyStatsState.dailyMap,
    goalConfig,
    profileRating,
    new Date()
  );

  const ratingLabel = progress.minRatingUsed > 0 ? ` (${progress.minRatingUsed}+ rating)` : '';
  const statusSuffix = progress.met ? ' — Goal met!' : '';
  $('#cfa_goal_progress_text').text(
    `${progress.qualifiedToday} / ${progress.targetCount} solved today${ratingLabel} (${progress.percent}%)${statusSuffix}`
  );

  const fillEl = $('#cfa_goal_bar_fill');
  fillEl.css('width', `${progress.percent}%`);
  fillEl.toggleClass('cfa-goal-met', progress.met);
}

function bindDailyRangeButtons() {
  $('.cfa-range-btn').on('click', function () {
    const days = Number($(this).attr('data-days'));
    if (!days || days === selectedDailyRangeDays) {
      return;
    }
    selectedDailyRangeDays = days;
    $('.cfa-range-btn').removeClass('cfa-active');
    $(this).addClass('cfa-active');

    if (dailyStatsState) {
      updateDailyChartAndRangeStats(selectedDailyRangeDays);
    }
  });
}

function showDailyError(message) {
  $('#cfa_daily_status')
    .addClass('cfa-error')
    .text(message);
}

function renderDailyStatsSection(resultArr) {
  if (!window.CFAnalyticsDaily) {
    showDailyError('Daily stats module failed to load.');
    return;
  }

  dailyStatsState = window.CFAnalyticsDaily.computeDailyStats(resultArr, new Date());

  $('#cfa_today_count').text(dailyStatsState.todayCount);
  const currentStreakSuffix = dailyStatsState.currentStreak > 0 && !dailyStatsState.streakIncludesToday
    ? 'd (active)'
    : 'd';
  $('#cfa_current_streak').text(`${dailyStatsState.currentStreak}${currentStreakSuffix}`);
  $('#cfa_best_streak').text(`${dailyStatsState.bestStreak}d`);

  if (dailyStatsState.totalUniqueSolved === 0) {
    $('#cfa_daily_status').removeClass('cfa-error').text('No accepted submissions found yet (counting first AC per problem).');
  } else {
    $('#cfa_daily_status')
      .removeClass('cfa-error')
      .text(`Unique problems solved: ${dailyStatsState.totalUniqueSolved} (first AC date, stacked by problem rating)`);
  }

  updateDailyChartAndRangeStats(selectedDailyRangeDays);
}

function updateDailyChartAndRangeStats(days) {
  if (!dailyStatsState || !window.CFAnalyticsDaily) {
    return;
  }

  const series = window.CFAnalyticsDaily.buildDailySeries(dailyStatsState.dailyMap, days, new Date());
  $('#cfa_range_total_label').text(`Last ${days} Days`);
  $('#cfa_range_total').text(series.totalInRange);
  $('#cfa_contest_split_label').text(`Contest / Practice (${days}D)`);
  $('#cfa_contest_split').text(`${series.contestInRange} / ${series.practiceInRange}`);
  $('#cfa_daily_avg_label').text(`Daily Avg (${days}D)`);
  $('#cfa_daily_avg').text(series.averagePerDay.toFixed(1));

  const canvas = document.getElementById('dailySolvedChart');
  if (!canvas) {
    return;
  }

  if (dailyChartInstance) {
    dailyChartInstance.destroy();
  }

  const ratingBands = window.CFAnalyticsDaily.RATING_BANDS;
  const datasets = [];
  for (let b = 0; b < ratingBands.length; b++) {
    const bandData = series.bandSeries[b];
    const hasValues = bandData.some((v) => v > 0);
    if (!hasValues) {
      continue;
    }
    datasets.push({
      label: ratingBands[b].label,
      data: bandData,
      backgroundColor: ratingBands[b].color,
      borderColor: ratingBands[b].border,
      borderWidth: 0.75,
    });
  }

  if (datasets.length === 0) {
    datasets.push({
      label: 'Problems Solved',
      data: series.counts,
      backgroundColor: 'rgba(180, 180, 180, 0.6)',
      borderColor: 'rgba(130, 130, 130, 1)',
      borderWidth: 0.75,
    });
  }

  const maxCount = Math.max(1, ...series.counts);
  const ctx = canvas.getContext('2d');

  dailyChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: series.labels,
      datasets: datasets,
    },
    options: {
      aspectRatio: 2.8,
      plugins: {
        legend: {
          display: true,
          position: 'bottom',
          labels: {
            boxWidth: 12,
            font: { size: 11 },
          },
        },
        tooltip: {
          mode: 'index',
          intersect: false,
          filter: function (item) {
            return item.parsed.y > 0;
          },
          callbacks: {
            title: function (items) {
              const idx = items && items.length ? items[0].dataIndex : -1;
              return idx >= 0 ? series.dateKeys[idx] : '';
            },
            label: function (item) {
              return `${item.dataset.label}: ${item.parsed.y}`;
            },
            footer: function (items) {
              const idx = items && items.length ? items[0].dataIndex : -1;
              if (idx < 0) {
                return '';
              }
              const total = series.counts[idx];
              const details = series.detailsByDay[idx] || [];
              if (total === 0) {
                return 'Total: 0 problems solved';
              }
              const preview = details
                .slice(0, 6)
                .map((d) => (d.rating ? `${d.id} (${d.rating})` : d.id))
                .join(', ');
              const extra = details.length > 6 ? ` (+${details.length - 6} more)` : '';
              return `Total: ${total} solved\n${preview}${extra}`;
            },
          },
        },
      },
      scales: {
        x: {
          stacked: true,
          ticks: {
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: days <= 7 ? 7 : 12,
          },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          suggestedMax: maxCount < 4 ? 4 : maxCount,
          ticks: {
            precision: 0,
            stepSize: maxCount <= 10 ? 1 : undefined,
          },
        },
      },
    },
  });
}

function renderTagRadarSection() {
  if (!window.CFAnalyticsDaily) {
    return;
  }

  const radar = window.CFAnalyticsDaily.computeTagRadar(problems, profileRating);
  $('#cfa_target_band_badge').text(`Target Band: ${radar.bandMin}–${radar.bandMax}`);
  $('#cfa_radar_subtitle').removeClass('cfa-error').text(
    `Solved ${radar.problemsInBand} problems in your target rating band (${radar.bandMin}–${radar.bandMax}).`
  );

  const weakEl = $('#cfa_weak_tags_list').empty();
  radar.weakTags.forEach(function (item) {
    const pill = $('<a>', {
      class: 'cfa-tag-pill cfa-tag-pill-weak',
      href: item.practiceUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
      text: `${item.tag} (${item.count})`,
      title: `Practice ${item.tag} problems rated ${radar.bandMin}-${radar.bandMax}`,
    });
    weakEl.append(pill);
  });

  const strongEl = $('#cfa_strong_tags_list').empty();
  if (radar.strongTags.length === 0) {
    strongEl.append($('<span>', { class: 'cfa-daily-status', text: 'No solved problems in this rating band yet.' }));
  } else {
    radar.strongTags.forEach(function (item) {
      const pill = $('<span>', {
        class: 'cfa-tag-pill cfa-tag-pill-strong',
        text: `${item.tag} (${item.count})`,
      });
      strongEl.append(pill);
    });
  }

  const canvas = document.getElementById('tagRadarChart');
  if (!canvas) {
    return;
  }
  if (tagRadarChartInstance) {
    tagRadarChartInstance.destroy();
  }

  const ctx = canvas.getContext('2d');
  tagRadarChartInstance = new Chart(ctx, {
    type: 'radar',
    data: {
      labels: radar.radarLabels,
      datasets: [{
        label: `Solved (${radar.bandMin}–${radar.bandMax})`,
        data: radar.radarCounts,
        backgroundColor: 'rgba(59, 89, 152, 0.2)',
        borderColor: 'rgba(59, 89, 152, 0.9)',
        pointBackgroundColor: 'rgba(59, 89, 152, 1)',
        borderWidth: 1.5,
      }],
    },
    options: {
      aspectRatio: 1.35,
      plugins: {
        legend: {
          display: false,
        },
      },
      scales: {
        r: {
          beginAtZero: true,
          ticks: {
            precision: 0,
          },
          pointLabels: {
            font: { size: 10 },
          },
        },
      },
    },
  });
}

function bindUpsolveToggle() {
  $('#cfa_upsolve_toggle').on('click', function () {
    showAllUpsolves = !showAllUpsolves;
    drawPendingUpsolvesList();
  });
}

function renderPendingUpsolvesSection(resultArr) {
  if (!window.CFAnalyticsDaily) {
    return;
  }
  pendingUpsolvesList = window.CFAnalyticsDaily.computePendingUpsolves(resultArr, problems);
  $('#cfa_upsolve_count').text(`${pendingUpsolvesList.length} pending`);
  $('#cfa_upsolve_subtitle').removeClass('cfa-error').text('Problems attempted in live or virtual contests that are still unsolved.');
  drawPendingUpsolvesList();
}

function drawPendingUpsolvesList() {
  const listEl = $('#cfa_upsolve_list').empty();
  const toggleBtn = $('#cfa_upsolve_toggle');

  if (pendingUpsolvesList.length === 0) {
    listEl.append($('<p>', {
      class: 'cfa-daily-status',
      text: 'Nice! No unsolved contest or virtual contest attempts found.',
    }));
    toggleBtn.hide();
    return;
  }

  const limit = showAllUpsolves ? pendingUpsolvesList.length : Math.min(12, pendingUpsolvesList.length);
  for (let i = 0; i < limit; i++) {
    const item = pendingUpsolvesList[i];
    const row = $('<div>', { class: 'cfa-upsolve-row' });

    const main = $('<div>', { class: 'cfa-upsolve-main' });
    main.append($('<a>', {
      class: 'cfa-upsolve-link',
      href: item.url,
      target: '_blank',
      rel: 'noopener noreferrer',
      text: `${item.key}: ${item.name}`,
    }));

    if (item.rating) {
      main.append($('<span>', {
        class: 'cfa-mini-badge',
        text: `${item.rating}`,
      }));
    }

    main.append($('<span>', {
      class: `cfa-mini-badge ${item.participantType === 'CONTESTANT' ? 'cfa-mini-contest' : 'cfa-mini-virtual'}`,
      text: item.participantType === 'CONTESTANT' ? 'Contest' : 'Virtual',
    }));

    const meta = $('<div>', { class: 'cfa-upsolve-meta' });
    const attemptLabel = item.attempts === 1 ? '1 attempt' : `${item.attempts} attempts`;
    meta.append($('<span>', { text: `${attemptLabel} (${item.lastVerdict})` }));

    row.append(main).append(meta);
    listEl.append(row);
  }

  if (pendingUpsolvesList.length > 12) {
    toggleBtn
      .text(showAllUpsolves ? 'Show fewer' : `Show all (${pendingUpsolvesList.length})`)
      .show();
  } else {
    toggleBtn.hide();
  }
}

function processData(resultArr) {
  for (var i = resultArr.length - 1; i >= 0; i--) {
    var sub = resultArr[i];
    if (!sub || !sub.problem) {
      continue;
    }
    var problemId = window.CFAnalyticsDaily
      ? window.CFAnalyticsDaily.getProblemKey(sub.problem)
      : `${sub.problem.contestId}-${sub.problem.index}`;

    if (!problems.has(problemId)) {
      problems.set(problemId, {
        solved: false,
        rating: sub.problem.rating,
        contestId: sub.problem.contestId,
        index: sub.problem.index,
        tags: Array.isArray(sub.problem.tags) ? sub.problem.tags : [],
      });
    }
    if (sub.verdict === 'OK') {
      let obj = problems.get(problemId);
      obj.solved = true;
      problems.set(problemId, obj);
    }
  }

  let unsolvedCount = 0;
  problems.forEach(function (prob, key) {
    if (prob.rating && prob.solved === true) {
      if (!ratings.has(prob.rating)) {
        ratings.set(prob.rating, 0);
      }
      let cnt = ratings.get(prob.rating);
      cnt++;
      ratings.set(prob.rating, cnt);
    }
    if (prob.solved === false) {
      unsolvedCount++;
      const problemURL = findProblemURL(prob.contestId, prob.index);
      const label = prob.contestId !== undefined && prob.contestId !== null
        ? `${prob.contestId}-${prob.index}`
        : key;
      const linkEl = $('<a>', {
        class: 'unsolved_problem',
        href: problemURL,
        text: label,
      });
      $('#unsolved_list').append(linkEl).append('     ');
    }
    if (prob.solved === true) {
      prob.tags.forEach(function (tag) {
        if (!tags.has(tag)) {
          tags.set(tag, 0);
        }
        let cnt = tags.get(tag);
        cnt++;
        tags.set(tag, cnt);
      });
    }
  });

  $('#unsolved_count').text(`Count : ${unsolvedCount}`);
  for (let [key, val] of ratings) {
    ratingChartLabel.push(key);
    ratingChartData.push(val);
    ratingChartBackgroundColor.push(ratingBackgroundColor(key));
  }
  for (let [key, val] of tags) {
    tagChartLabel.push(key);
    tagChartData.push(val);
  }
}

function findProblemURL(contestId, index) {
  if (contestId && contestId.toString().length <= 4) {
    return `https://codeforces.com/problemset/problem/${contestId}/${index}`;
  }
  return `https://codeforces.com/problemset/gymProblem/${contestId}/${index}`;
}

function createProblemRatingChart() {
  var ctx = document.getElementById('problemRatingChart').getContext('2d');
  new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ratingChartLabel,
      datasets: [{
        label: 'Problems Solved',
        data: ratingChartData,
        backgroundColor: ratingChartBackgroundColor,
        borderColor: 'rgba(0,0,0,1)',
        borderWidth: 0.75,
      }],
    },
    options: {
      aspectRatio: 2.5,
      scales: {
        x: {
          title: {
            text: 'Problem Rating',
            display: false,
          },
        },
        y: {
          title: {
            text: 'Problems Solved',
            display: false,
          },
          beginAtZero: true,
        },
      },
    },
  });
}

function createTagChart() {
  var ctx = document.getElementById('tagChart').getContext('2d');
  new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: tagChartLabel,
      datasets: [{
        label: 'Tags Solved',
        data: tagChartData,
        backgroundColor: colorArray,
        borderWidth: 0.5,
      }],
    },
    options: {
      aspectRatio: 2,
      plugins: {
        legend: {
          display: false,
          position: 'right',
        },
      },
    },
  });

  for (var i = 0; i < tagChartLabel.length; i++) {
    const color = colorArray[i % colorArray.length];
    const li = $('<li>');
    const svg = $(`<svg width="12" height="12"><rect width="12" height="12" style="fill:${color};stroke-width:1;stroke:rgb(0,0,0)" /></svg>`);
    li.append(svg).append(document.createTextNode(` ${tagChartLabel[i]} : ${tagChartData[i]}`));
    $('#legend_unordered_list').append(li);
  }
}

function ratingBackgroundColor(rating) {
  const legendaryGrandmaster = 'rgba(170,0,0,0.9)';
  const internationalGrandmaster = 'rgba(255,51,51,0.9)';
  const grandmaster = 'rgba(255,119,119,0.9)';
  const internationalMaster = 'rgba(255,187,85,0.9)';
  const master = 'rgba(255,204,136,0.9)';
  const candidateMaster = 'rgba(255,136,255,0.9)';
  const expert = 'rgba(170,170,255,0.9)';
  const specialist = 'rgba(119,221,187,0.9)';
  const pupil = 'rgba(119,255,119,0.9)';
  const newbie = 'rgba(204,204,204,0.9)';
  if (rating >= 3000) {
    return legendaryGrandmaster;
  } else if (rating >= 2600 && rating <= 2999) {
    return internationalGrandmaster;
  } else if (rating >= 2400 && rating <= 2599) {
    return grandmaster;
  } else if (rating >= 2300 && rating <= 2399) {
    return internationalMaster;
  } else if (rating >= 2100 && rating <= 2299) {
    return master;
  } else if (rating >= 1900 && rating <= 2099) {
    return candidateMaster;
  } else if (rating >= 1600 && rating <= 1899) {
    return expert;
  } else if (rating >= 1400 && rating <= 1599) {
    return specialist;
  } else if (rating >= 1200 && rating <= 1399) {
    return pupil;
  }
  return newbie;
}
