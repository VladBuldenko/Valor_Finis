import { useState } from "react";
import { useRouter } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";

import { useAuth } from "../auth/auth-context";
import { validateGoalForm } from "./goal-validation";
import { createGoal } from "./goal.service";
import { styles } from "./goals.styles";
import { getUserFacingErrorMessage } from "../../api/user-facing-error";

export function GoalCreateScreen() {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const router = useRouter();

  const [name, setName] = useState("");
  const [targetAmount, setTargetAmount] = useState("");
  const [targetDate, setTargetDate] = useState("");

  // Currency defaults to EUR and is chosen once here: a Goal's currency can never be
  // changed afterwards (Edit Goal shows it read-only), and a reservation needs an Account
  // in the same currency.
  const [currency, setCurrency] = useState("EUR");

  const createGoalMutation = useMutation({
    mutationFn: createGoal,

    onSuccess: async () => {
      // Goal creation affects the goals list itself and the goal-progress
      // analytics the Goals screen joins against, but not budget or expense
      // analytics, which are unaffected by creating a goal.
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["goals", session?.user.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ["analytics", "goal-progress", session?.user.id],
        }),
      ]);

      router.back();
    },

    onError: (mutationError) => {
      const message = getUserFacingErrorMessage(mutationError, "Unable to create goal.");

      Alert.alert("Create goal failed", message);
    },
  });

  function handleCreateGoal() {
    // Guards against duplicate submissions from a double tap while the
    // request is already in flight.
    if (createGoalMutation.isPending) {
      return;
    }

    const validationError = validateGoalForm({
      name,
      targetAmount,
      targetDate,
      currency,
    });

    if (validationError) {
      Alert.alert("Invalid goal", validationError);
      return;
    }

    const normalizedName = name.trim();
    const normalizedTargetAmount = targetAmount.trim().replace(",", ".");
    const trimmedTargetDate = targetDate.trim();

    createGoalMutation.mutate({
      name: normalizedName,
      target_amount: normalizedTargetAmount,
      currency: currency.trim().toUpperCase(),
      target_date: trimmedTargetDate || null,
    });
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.title}>Create goal</Text>

          <Text style={styles.helperText}>* Required fields</Text>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Name *</Text>

            <TextInput
              style={styles.input}
              placeholder="e.g. Emergency fund"
              value={name}
              onChangeText={setName}
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Target amount *</Text>

            <TextInput
              style={styles.input}
              placeholder="0.00"
              value={targetAmount}
              onChangeText={setTargetAmount}
              keyboardType="decimal-pad"
            />
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Target date</Text>

            <TextInput
              style={[styles.input, styles.inputOptional]}
              placeholder="YYYY-MM-DD"
              value={targetDate}
              onChangeText={setTargetDate}
            />

            <Text style={styles.helperText}>
              Optional — leave blank for no target date.
            </Text>
          </View>

          <View style={styles.formGroup}>
            <Text style={styles.label}>Currency *</Text>

            <TextInput
              style={styles.input}
              placeholder="EUR"
              value={currency}
              onChangeText={setCurrency}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={3}
            />

            <Text style={styles.helperText}>
              Three-letter code. It cannot be changed later, and money can only be reserved from an account in the same currency.
            </Text>
          </View>

          <Pressable
            disabled={createGoalMutation.isPending}
            onPress={handleCreateGoal}
            style={[styles.button, styles.formGroup]}
          >
            {createGoalMutation.isPending ? (
              <ActivityIndicator />
            ) : (
              <Text style={styles.buttonText}>Save goal</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
