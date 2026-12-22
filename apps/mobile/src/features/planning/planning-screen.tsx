import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshControl, SafeAreaView, ScrollView, Text, View } from "react-native";

import { QueryBoundary } from "../../components/query-states";
import { refetcherOf, useScreenRefresh } from "../../lib/screen-refresh";
import { useAuth } from "../auth/auth-context";
import { styles } from "../goals/goals.styles";
import {
  PLANNING_DISCLAIMER,
  PLANNING_EMPTY,
  PLANNING_INTRO,
  PLANNING_LINK_NOTE,
  PLANNING_TITLE,
  goalViews,
  historyAdjustmentNote,
  historyRows,
  isPlanEmpty,
  limitationNotices,
  monthViews,
  obligationViews,
  planningHeadline,
} from "./planning-view";
import { getIntegratedPlanning } from "./planning.service";
import type { IntegratedPlanning } from "./planning.types";

// The cache key sits under ["goals", userId], so every Goal change (create, edit, delete,
// priorities, contributions) refreshes the plan; the income/expense and the bill/link
// caches invalidate it explicitly (goal-cache, future-obligation-cache).
export const INTEGRATED_PLANNING_KEY_SUFFIX = "integrated-planning";

// VF-GOALS-PLANNING-002C3: the one Financial planning screen. Read-only and advisory.
// Every figure, count and choice of sentence comes from the backend's
// GET /goals/integrated-planning; nothing is calculated here and nothing is stored,
// scheduled, paid or reserved. The query is owned here so pull-to-refresh re-reads it.
export function PlanningScreen() {
  const { session } = useAuth();
  const query = useQuery({
    queryKey: ["goals", session?.user.id, INTEGRATED_PLANNING_KEY_SUFFIX],
    queryFn: ({ signal }) => getIntegratedPlanning(signal),
    enabled: Boolean(session),
  });
  const refresh = useScreenRefresh(() => [refetcherOf(query)]);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refresh.refreshing} onRefresh={refresh.onRefresh} />}
      >
        <Text style={styles.title} accessibilityRole="header">
          {PLANNING_TITLE}
        </Text>

        <QueryBoundary query={query} what="financial plan">
          {(plan) => (isPlanEmpty(plan) ? <Text style={styles.overviewText}>{PLANNING_EMPTY}</Text> : <PlanBody plan={plan} />)}
        </QueryBoundary>
      </ScrollView>
    </SafeAreaView>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.card}>
      <Text style={styles.name} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function PlanBody({ plan }: { plan: IntegratedPlanning }) {
  const history = historyRows(plan);
  const note = historyAdjustmentNote(plan);
  const months = monthViews(plan);
  const goals = goalViews(plan);
  const obligations = obligationViews(plan);

  return (
    <View>
      <Text style={styles.overviewText}>{PLANNING_INTRO}</Text>
      <Text style={styles.overviewText}>{planningHeadline(plan)}</Text>

      <Section title="Historical overview">
        {history.length === 0 ? (
          <Text style={styles.overviewText}>No averages yet: the recorded history is too thin to use.</Text>
        ) : (
          history.map((row) => (
            <Text key={row.label} style={styles.overviewText} accessibilityLabel={`${row.label}: ${row.value}`}>
              {row.label}: {row.value}
            </Text>
          ))
        )}
        {note ? <Text style={styles.overviewHelperText}>{note}</Text> : null}
        <Text style={styles.overviewHelperText}>{PLANNING_LINK_NOTE}</Text>
      </Section>

      <Section title="Monthly plan">
        {months.map((month) => (
          <View key={month.key} accessible accessibilityLabel={`${month.label}. ${month.remainderLabel}: ${month.remainderValue}. ${month.details.join(". ")}`}>
            <Text style={styles.overviewLabel}>
              {month.label}
              {month.isCurrent ? " (this month)" : ""}
            </Text>
            <Text style={styles.overviewText}>
              {month.remainderLabel}: {month.remainderValue}
            </Text>
            {month.details.map((line) => (
              <Text key={line} style={styles.overviewHelperText}>
                {line}
              </Text>
            ))}
          </View>
        ))}
      </Section>

      <Section title="Goals">
        {goals.length === 0 ? (
          <Text style={styles.overviewText}>No Goal needs planned savings right now.</Text>
        ) : (
          goals.map((goal) => (
            <View key={goal.key}>
              <Text style={styles.overviewLabel}>
                {goal.name} · {goal.priority}
              </Text>
              {goal.lines.map((line) => (
                <Text key={line} style={styles.overviewText}>
                  {line}
                </Text>
              ))}
            </View>
          ))
        )}
      </Section>

      <Section title="Upcoming bills">
        {obligations.rows.length === 0 ? (
          <Text style={styles.overviewText}>No upcoming bills in the next {plan.horizon_months} months.</Text>
        ) : (
          obligations.rows.map((row) => (
            <View key={row.key}>
              <Text style={styles.overviewLabel}>{row.name}</Text>
              <Text style={styles.overviewText}>
                {row.when} · {row.amount}
              </Text>
              <Text style={styles.overviewHelperText}>{row.status}</Text>
            </View>
          ))
        )}
        {obligations.hiddenCount > 0 ? (
          <Text style={styles.overviewHelperText}>and {obligations.hiddenCount} more in the next {plan.horizon_months} months</Text>
        ) : null}
      </Section>

      <Section title="Limits of this plan">
        {limitationNotices(plan).map((notice) => (
          <Text key={notice} style={styles.overviewText}>
            {notice}
          </Text>
        ))}
        <Text style={styles.overviewHelperText}>{PLANNING_DISCLAIMER}</Text>
      </Section>
    </View>
  );
}
