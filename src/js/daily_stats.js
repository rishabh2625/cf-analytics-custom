(function (root) {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const RATING_BANDS = [
    { key: 'unrated_1199', label: '<1200 / Unrated', color: 'rgba(180, 180, 180, 0.9)', border: 'rgba(130, 130, 130, 1)', test: (r) => !r || r < 1200 },
    { key: '1200_1399', label: '1200–1399', color: 'rgba(119, 255, 119, 0.85)', border: 'rgba(60, 180, 60, 1)', test: (r) => r >= 1200 && r <= 1399 },
    { key: '1400_1599', label: '1400–1599', color: 'rgba(119, 221, 187, 0.9)', border: 'rgba(40, 155, 125, 1)', test: (r) => r >= 1400 && r <= 1599 },
    { key: '1600_1899', label: '1600–1899', color: 'rgba(170, 170, 255, 0.9)', border: 'rgba(90, 90, 210, 1)', test: (r) => r >= 1600 && r <= 1899 },
    { key: '1900_2099', label: '1900–2099', color: 'rgba(255, 136, 255, 0.9)', border: 'rgba(180, 60, 180, 1)', test: (r) => r >= 1900 && r <= 2099 },
    { key: '2100_2399', label: '2100–2399', color: 'rgba(255, 187, 85, 0.9)', border: 'rgba(205, 125, 20, 1)', test: (r) => r >= 2100 && r <= 2399 },
    { key: '2400_plus', label: '2400+', color: 'rgba(255, 85, 85, 0.9)', border: 'rgba(190, 20, 20, 1)', test: (r) => r >= 2400 },
  ];

  const CORE_CP_TAGS = [
    'implementation',
    'math',
    'greedy',
    'dp',
    'data structures',
    'binary search',
    'graphs',
    'dfs and similar',
    'trees',
    'number theory',
    'two pointers',
    'combinatorics',
    'bitmasks',
    'strings',
    'shortest paths',
  ];

  /**
   * Formats a Date into a local YYYY-MM-DD calendar key.
   * @param {Date} date
   * @returns {string}
   */
  function formatLocalDateKey(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  /**
   * Parses a YYYY-MM-DD key into a local midnight Date.
   * @param {string} dateKey
   * @returns {Date}
   */
  function parseLocalDateKey(dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number);
    return new Date(year, month - 1, day);
  }

  /**
   * Returns a new local Date shifted by the given number of calendar days.
   * @param {Date} date
   * @param {number} offsetDays
   * @returns {Date}
   */
  function addCalendarDays(date, offsetDays) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offsetDays);
  }

  /**
   * Converts a YYYY-MM-DD key to a monotonic integer day index immune to DST.
   * @param {string} dateKey
   * @returns {number}
   */
  function toDayNumber(dateKey) {
    const [year, month, day] = dateKey.split('-').map(Number);
    return Math.round(Date.UTC(year, month - 1, day) / 86400000);
  }

  /**
   * Formats a YYYY-MM-DD key into a short label like "Dec 08".
   * @param {string} dateKey
   * @returns {string}
   */
  function formatShortDateLabel(dateKey) {
    const [, monthStr, dayStr] = dateKey.split('-');
    const monthIndex = Number(monthStr) - 1;
    return `${MONTHS[monthIndex] || monthStr} ${dayStr}`;
  }

  /**
   * Returns a stable unique identifier for a Codeforces problem.
   * @param {object} problem
   * @returns {string}
   */
  function getProblemKey(problem) {
    if (!problem) {
      return 'unknown';
    }
    if (problem.contestId !== undefined && problem.contestId !== null) {
      return `${problem.contestId}-${problem.index || ''}`;
    }
    return `${problem.problemsetName || 'gym'}-${problem.index || ''}-${problem.name || ''}`;
  }

  /**
   * Returns the RATING_BANDS index for a given problem rating.
   * @param {number|undefined|null} rating
   * @returns {number}
   */
  function getRatingBandIndex(rating) {
    for (let i = 0; i < RATING_BANDS.length; i++) {
      if (RATING_BANDS[i].test(rating)) {
        return i;
      }
    }
    return 0;
  }

  /**
   * Builds a direct URL to a Codeforces contest/problemset/gym problem.
   * @param {number|string|undefined} contestId
   * @param {string|undefined} index
   * @returns {string}
   */
  function getProblemUrl(contestId, index) {
    if (!contestId) {
      return 'https://codeforces.com/problemset';
    }
    if (String(contestId).length <= 4) {
      return `https://codeforces.com/problemset/problem/${contestId}/${index || ''}`;
    }
    return `https://codeforces.com/problemset/gymProblem/${contestId}/${index || ''}`;
  }

  /**
   * Computes daily solved counts (counting each problem once on its first AC date),
   * rating band breakdowns, contest vs practice counts, and streaks in local time.
   * @param {Array<object>} submissions
   * @param {Date} [nowDate]
   * @returns {object}
   */
  function computeDailyStats(submissions, nowDate = new Date()) {
    const firstAcByProblem = new Map();

    if (Array.isArray(submissions)) {
      for (let i = 0; i < submissions.length; i++) {
        const sub = submissions[i];
        if (
          !sub ||
          sub.verdict !== 'OK' ||
          typeof sub.creationTimeSeconds !== 'number' ||
          !Number.isFinite(sub.creationTimeSeconds) ||
          !sub.problem
        ) {
          continue;
        }

        const key = getProblemKey(sub.problem);
        const participantType = sub.author && sub.author.participantType ? sub.author.participantType : 'PRACTICE';
        const isContestSolve = participantType === 'CONTESTANT';
        const existing = firstAcByProblem.get(key);

        if (!existing || sub.creationTimeSeconds < existing.timeSeconds) {
          firstAcByProblem.set(key, {
            timeSeconds: sub.creationTimeSeconds,
            displayId: key,
            rating: typeof sub.problem.rating === 'number' ? sub.problem.rating : null,
            isContestSolve,
            participantType,
          });
        }
      }
    }

    const dailyMap = new Map();
    const sortedFirstAcs = [...firstAcByProblem.values()].sort((a, b) => a.timeSeconds - b.timeSeconds);
    let totalContestSolves = 0;
    let totalPracticeSolves = 0;

    for (let i = 0; i < sortedFirstAcs.length; i++) {
      const entry = sortedFirstAcs[i];
      const dateKey = formatLocalDateKey(new Date(entry.timeSeconds * 1000));
      if (!dailyMap.has(dateKey)) {
        dailyMap.set(dateKey, {
          count: 0,
          contestCount: 0,
          practiceCount: 0,
          bandCounts: new Array(RATING_BANDS.length).fill(0),
          problems: [],
          problemDetails: [],
        });
      }
      const bucket = dailyMap.get(dateKey);
      bucket.count += 1;
      if (entry.isContestSolve) {
        bucket.contestCount += 1;
        totalContestSolves += 1;
      } else {
        bucket.practiceCount += 1;
        totalPracticeSolves += 1;
      }
      bucket.bandCounts[getRatingBandIndex(entry.rating)] += 1;
      bucket.problems.push(entry.displayId);
      bucket.problemDetails.push({
        id: entry.displayId,
        rating: entry.rating,
        isContestSolve: entry.isContestSolve,
      });
    }

    const todayDate = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());
    const todayKey = formatLocalDateKey(todayDate);
    const yesterdayDate = addCalendarDays(todayDate, -1);
    const yesterdayKey = formatLocalDateKey(yesterdayDate);

    const todayCount = dailyMap.has(todayKey) ? dailyMap.get(todayKey).count : 0;
    const yesterdayCount = dailyMap.has(yesterdayKey) ? dailyMap.get(yesterdayKey).count : 0;

    let currentStreak = 0;
    let streakIncludesToday = false;
    let cursorDate = null;

    if (todayCount > 0) {
      cursorDate = todayDate;
      streakIncludesToday = true;
    } else if (yesterdayCount > 0) {
      cursorDate = yesterdayDate;
    }

    while (cursorDate !== null) {
      const cursorKey = formatLocalDateKey(cursorDate);
      if (dailyMap.has(cursorKey) && dailyMap.get(cursorKey).count > 0) {
        currentStreak += 1;
        cursorDate = addCalendarDays(cursorDate, -1);
      } else {
        break;
      }
    }

    const sortedDayNumbers = [...dailyMap.keys()].sort().map(toDayNumber);
    let bestStreak = 0;
    let runningStreak = 0;
    let prevDayNum = null;

    for (let i = 0; i < sortedDayNumbers.length; i++) {
      const dayNum = sortedDayNumbers[i];
      if (prevDayNum !== null && dayNum === prevDayNum + 1) {
        runningStreak += 1;
      } else {
        runningStreak = 1;
      }
      if (runningStreak > bestStreak) {
        bestStreak = runningStreak;
      }
      prevDayNum = dayNum;
    }

    return {
      dailyMap,
      todayCount,
      totalUniqueSolved: firstAcByProblem.size,
      totalContestSolves,
      totalPracticeSolves,
      currentStreak,
      streakIncludesToday,
      bestStreak,
    };
  }

  /**
   * Builds a contiguous daily time series (including stacked rating-band counts)
   * ending today for the requested day window.
   * @param {Map<string, object>} dailyMap
   * @param {number} days
   * @param {Date} [nowDate]
   * @returns {object}
   */
  function buildDailySeries(dailyMap, days, nowDate = new Date()) {
    const safeDays = Math.max(1, Number(days) || 30);
    const todayDate = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate());

    const dateKeys = [];
    const labels = [];
    const counts = [];
    const bandSeries = RATING_BANDS.map(() => []);
    const problemsByDay = [];
    const detailsByDay = [];
    let totalInRange = 0;
    let contestInRange = 0;
    let practiceInRange = 0;

    for (let offset = -(safeDays - 1); offset <= 0; offset++) {
      const dateObj = addCalendarDays(todayDate, offset);
      const key = formatLocalDateKey(dateObj);
      const bucket = dailyMap.get(key);
      const count = bucket ? bucket.count : 0;

      dateKeys.push(key);
      labels.push(formatShortDateLabel(key));
      counts.push(count);
      problemsByDay.push(bucket ? bucket.problems : []);
      detailsByDay.push(bucket ? bucket.problemDetails : []);

      for (let b = 0; b < RATING_BANDS.length; b++) {
        bandSeries[b].push(bucket && bucket.bandCounts ? bucket.bandCounts[b] : 0);
      }

      totalInRange += count;
      if (bucket) {
        contestInRange += bucket.contestCount || 0;
        practiceInRange += bucket.practiceCount || 0;
      }
    }

    return {
      dateKeys,
      labels,
      counts,
      bandSeries,
      problemsByDay,
      detailsByDay,
      totalInRange,
      contestInRange,
      practiceInRange,
      averagePerDay: totalInRange / safeDays,
    };
  }

  /**
   * Evaluates today's solve count against the user's configured daily goal.
   * @param {Map<string, object>} dailyMap
   * @param {{targetCount?: number, minRating?: number|string}} goalConfig
   * @param {number|null} userRating
   * @param {Date} [nowDate]
   * @returns {object}
   */
  function computeDailyGoalProgress(dailyMap, goalConfig, userRating, nowDate = new Date()) {
    const targetCount = Math.max(1, Number(goalConfig && goalConfig.targetCount) || 2);
    const rawMinRating = goalConfig && goalConfig.minRating !== undefined ? goalConfig.minRating : 0;

    let minRatingUsed = 0;
    if (rawMinRating === 'auto') {
      minRatingUsed = typeof userRating === 'number' && userRating > 0
        ? Math.max(800, Math.floor(userRating / 100) * 100)
        : 800;
    } else {
      minRatingUsed = Math.max(0, Number(rawMinRating) || 0);
    }

    const todayKey = formatLocalDateKey(new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()));
    const bucket = dailyMap.get(todayKey);
    let qualifiedToday = 0;

    if (bucket && Array.isArray(bucket.problemDetails)) {
      for (let i = 0; i < bucket.problemDetails.length; i++) {
        const detail = bucket.problemDetails[i];
        if (minRatingUsed === 0 || (typeof detail.rating === 'number' && detail.rating >= minRatingUsed)) {
          qualifiedToday += 1;
        }
      }
    }

    const percent = Math.min(100, Math.round((qualifiedToday / targetCount) * 100));
    return {
      targetCount,
      minRatingUsed,
      qualifiedToday,
      totalToday: bucket ? bucket.count : 0,
      percent,
      met: qualifiedToday >= targetCount,
    };
  }

  /**
   * Finds unsolved problems that were attempted in live or virtual contests.
   * @param {Array<object>} submissions
   * @param {Map<string, object>} problemsMap
   * @returns {Array<object>}
   */
  function computePendingUpsolves(submissions, problemsMap) {
    const pendingMap = new Map();

    if (!Array.isArray(submissions)) {
      return [];
    }

    for (let i = 0; i < submissions.length; i++) {
      const sub = submissions[i];
      if (!sub || !sub.problem || !sub.author) {
        continue;
      }

      const pType = sub.author.participantType;
      if (pType !== 'CONTESTANT' && pType !== 'VIRTUAL') {
        continue;
      }

      const key = getProblemKey(sub.problem);
      const probState = problemsMap && problemsMap.get(key);
      if (probState && probState.solved === true) {
        continue;
      }
      if (sub.verdict === 'OK') {
        continue;
      }

      const existing = pendingMap.get(key);
      const timeSec = typeof sub.creationTimeSeconds === 'number' ? sub.creationTimeSeconds : 0;
      if (!existing) {
        pendingMap.set(key, {
          key,
          contestId: sub.problem.contestId || sub.contestId || null,
          index: sub.problem.index || '',
          name: sub.problem.name || key,
          rating: typeof sub.problem.rating === 'number' ? sub.problem.rating : null,
          tags: Array.isArray(sub.problem.tags) ? sub.problem.tags : [],
          participantType: pType,
          attempts: 1,
          lastAttemptSeconds: timeSec,
          lastVerdict: sub.verdict || 'ATTEMPTED',
          url: getProblemUrl(sub.problem.contestId || sub.contestId, sub.problem.index),
        });
      } else {
        existing.attempts += 1;
        if (timeSec > existing.lastAttemptSeconds) {
          existing.lastAttemptSeconds = timeSec;
          existing.lastVerdict = sub.verdict || existing.lastVerdict;
        }
        if (pType === 'CONTESTANT') {
          existing.participantType = 'CONTESTANT';
        }
      }
    }

    return [...pendingMap.values()].sort((a, b) => b.lastAttemptSeconds - a.lastAttemptSeconds);
  }

  /**
   * Computes tag coverage in the user's target rating band and surfaces
   * strongest and under-practiced tags with direct Codeforces practice URLs.
   * @param {Map<string, object>} problemsMap
   * @param {number|null} userRating
   * @returns {object}
   */
  function computeTagRadar(problemsMap, userRating) {
    const solvedRatings = [];
    if (problemsMap) {
      problemsMap.forEach((prob) => {
        if (prob && prob.solved === true && typeof prob.rating === 'number') {
          solvedRatings.push(prob.rating);
        }
      });
    }

    let baseRating = typeof userRating === 'number' && userRating > 0 ? userRating : null;
    if (baseRating === null && solvedRatings.length > 0) {
      solvedRatings.sort((a, b) => a - b);
      baseRating = solvedRatings[Math.floor(solvedRatings.length / 2)];
    }
    if (baseRating === null) {
      baseRating = 1200;
    }

    const roundedBase = Math.max(800, Math.round(baseRating / 100) * 100);
    const bandMin = Math.max(800, roundedBase - 100);
    const bandMax = roundedBase + 300;

    const tagCounts = new Map();
    for (let i = 0; i < CORE_CP_TAGS.length; i++) {
      tagCounts.set(CORE_CP_TAGS[i], 0);
    }

    let problemsInBand = 0;
    if (problemsMap) {
      problemsMap.forEach((prob) => {
        if (!prob || prob.solved !== true || typeof prob.rating !== 'number') {
          return;
        }
        if (prob.rating < bandMin || prob.rating > bandMax) {
          return;
        }
        problemsInBand += 1;
        const probTags = Array.isArray(prob.tags) ? prob.tags : [];
        for (let i = 0; i < probTags.length; i++) {
          const tag = probTags[i];
          if (tagCounts.has(tag)) {
            tagCounts.set(tag, tagCounts.get(tag) + 1);
          }
        }
      });
    }

    const radarLabels = CORE_CP_TAGS.slice();
    const radarCounts = radarLabels.map((tag) => tagCounts.get(tag) || 0);

    const ranked = radarLabels
      .map((tag) => ({
        tag,
        count: tagCounts.get(tag) || 0,
        practiceUrl: `https://codeforces.com/problemset?tags=${encodeURIComponent(tag)},${bandMin}-${bandMax}`,
      }))
      .sort((a, b) => a.count - b.count || a.tag.localeCompare(b.tag));

    const weakTags = ranked.slice(0, 5);
    const strongTags = ranked
      .slice()
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .filter((item) => item.count > 0)
      .slice(0, 5);

    return {
      baseRating: roundedBase,
      bandMin,
      bandMax,
      problemsInBand,
      radarLabels,
      radarCounts,
      weakTags,
      strongTags,
    };
  }

  const exported = {
    RATING_BANDS,
    CORE_CP_TAGS,
    formatLocalDateKey,
    parseLocalDateKey,
    addCalendarDays,
    formatShortDateLabel,
    getProblemKey,
    getProblemUrl,
    getRatingBandIndex,
    computeDailyStats,
    buildDailySeries,
    computeDailyGoalProgress,
    computePendingUpsolves,
    computeTagRadar,
  };

  root.CFAnalyticsDaily = exported;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
