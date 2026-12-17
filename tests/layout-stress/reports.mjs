export function aggregateIssues(cases) {
  const rules = new Map();
  const phases = new Map();
  let issueOccurrences = 0;
  let scenariosWithFindings = 0;

  for (const row of cases) {
    if (row.issues.length) scenariosWithFindings++;
    for (const issue of row.issues) {
      issueOccurrences++;
      const rule = rules.get(issue.rule) ?? { occurrences: 0, caseIds: new Set() };
      rule.occurrences++;
      rule.caseIds.add(row.id);
      rules.set(issue.rule, rule);

      const phase = phases.get(issue.phase) ?? { occurrences: 0, caseIds: new Set() };
      phase.occurrences++;
      phase.caseIds.add(row.id);
      phases.set(issue.phase, phase);
    }
  }

  const finish = map => Object.fromEntries([...map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => [key, { occurrences: value.occurrences, scenarios: value.caseIds.size }]));

  return {
    issueOccurrences,
    scenariosWithFindings,
    byRule: finish(rules),
    byPhase: finish(phases),
  };
}

export function buildRunSummary({
  status,
  level,
  startedAt,
  finishedAt,
  elapsedMs,
  expectedCases,
  recordedCases,
  plannedCases,
  runnerErrors,
  coverage,
  metadata,
  runError = null,
  releaseError = null,
  interruptedBy = null,
}) {
  const clean = recordedCases.filter(row => row.status === 'clean').length;
  const degradedCases = recordedCases.filter(row => (row.degradations ?? []).length > 0).length;
  const degradations = recordedCases.reduce((sum, row) => sum + (row.degradations ?? []).length, 0);
  const candidateCases = recordedCases.filter(row => row.status === 'issues').length;
  const caseErrors = recordedCases.filter(row => row.status === 'error').length;
  const findings = aggregateIssues(recordedCases);
  const groups = {};
  for (const group of [...new Set(plannedCases.map(row => row.group))].sort()) {
    groups[group] = {
      expected: plannedCases.filter(row => row.group === group).length,
      completed: recordedCases.filter(row => row.group === group).length,
    };
  }

  return {
    type: 'summary',
    schemaVersion: 1,
    status,
    level,
    startedAt,
    finishedAt,
    elapsedMs,
    casesPerSecond: elapsedMs > 0 ? recordedCases.length / (elapsedMs / 1000) : 0,
    expected: expectedCases,
    recorded: recordedCases.length,
    missing: expectedCases - recordedCases.length,
    cases: recordedCases.length,
    clean,
    degradedCases,
    degradations,
    candidateCases,
    errors: runnerErrors + caseErrors,
    runnerErrors,
    caseErrors,
    issues: findings.issueOccurrences,
    findings,
    groups,
    coverage,
    metadata,
    runError,
    releaseError,
    interruptedBy,
  };
}
