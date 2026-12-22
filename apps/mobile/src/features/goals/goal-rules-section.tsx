import { Link } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";

import { useAuth } from "../auth/auth-context";
import { describeRuleError } from "../financial-rules/financial-rule-errors";
import { financialRuleKeys } from "../financial-rules/financial-rule-query-keys";
import { executionModeInfo, ruleStatusInfo } from "../financial-rules/financial-rule-presentation";
import { financialRulesService } from "../financial-rules/financial-rule.service";
import { rulesTargetingGoal } from "./goal-summary-view";
import { styles } from "./goals.styles";

const SIGNED_OUT_KEY = ["financial-rules", "signed-out"] as const;

// "Rules for this goal" (VF-GOALS-FINAL): the existing income-allocation rules
// that name this Goal as a target, read from the same rule list the Rules screen
// uses. Read-only: a rule is created, changed and run only from the Rules screens,
// which a tap here opens. Nothing is calculated or stored here.
export function GoalRulesSection({ goalId }: { goalId: string }) {
  const { session } = useAuth();
  const userId = session?.user.id;
  const query = useQuery({
    queryKey: userId ? financialRuleKeys.ruleList(userId) : SIGNED_OUT_KEY,
    queryFn: ({ signal }) => financialRulesService.listRules(signal),
    enabled: Boolean(userId),
  });
  const rules = rulesTargetingGoal(query.data ?? [], goalId);

  return (
    <View style={styles.formGroup}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        Rules for this goal
      </Text>

      {query.isError ? (
        <>
          <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
            {describeRuleError(query.error, "Could not load your rules.").message}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry loading rules"
            style={styles.editButton}
            disabled={query.isFetching}
            onPress={() => void query.refetch()}
          >
            <Text style={styles.editButtonText}>Retry</Text>
          </Pressable>
        </>
      ) : query.isSuccess && rules.length === 0 ? (
        <Text style={styles.secondaryText}>No rule saves into this goal yet.</Text>
      ) : (
        rules.map((rule) => {
          const status = ruleStatusInfo(rule.status);

          return (
            <Link key={rule.id} href={{ pathname: "/rules/[id]", params: { id: rule.id } }} asChild>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${rule.name}. ${status.label}. ${executionModeInfo(rule.execution_mode).label}`}
                style={styles.editButton}
              >
                <Text style={styles.editButtonText}>
                  {rule.name} · {status.label} · {executionModeInfo(rule.execution_mode).label}
                </Text>
              </Pressable>
            </Link>
          );
        })
      )}
    </View>
  );
}
