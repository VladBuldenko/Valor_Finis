// Text, amount and select fields.
import { useState } from "react";

import { AmountField, AppText, Button, SelectField, TextField, useGraphite } from "../../src/ui/components/index.ts";
import { analyzeAmount } from "../../src/ui/finance/amount-input.ts";
import { optionTestId, uiIds, uiScopes } from "../../src/ui/test-ids.ts";
import { sessionInstanceKeys } from "../../src/ui/testing/session-instance-keys.ts";
import { useGallery } from "../context.ts";
import { accountCurrency, accountKeys, amountSamples, categoryKeys } from "../fixtures.ts";
import { Panel, Row } from "../parts.tsx";

export function TextFields() {
  const { g } = useGallery();
  const [title, setTitle] = useState("");
  const [touched, setTouched] = useState(false);
  const [required, setRequired] = useState("");
  const [secret, setSecret] = useState("");
  const [note, setNote] = useState("");

  return (
    <Panel>
      <TextField
        error={touched && title.trim() === "" ? g("fields.titleError") : undefined}
        helper={g("fields.titleHelper")}
        label={g("fields.title")}
        onBlur={() => setTouched(true)}
        onChangeText={setTitle}
        placeholder={g("fields.titlePlaceholder")}
        required
        returnKeyType="done"
        testID={uiIds.gallery.textPlain}
        value={title}
      />
      <TextField
        error={required.trim() === "" ? g("fields.requiredError") : undefined}
        label={g("fields.required")}
        onChangeText={setRequired}
        testID={uiIds.gallery.textError}
        value={required}
      />
      <TextField autoCapitalize="none" autoCorrect={false} label={g("fields.secure")} onChangeText={setSecret} secureTextEntry testID={uiIds.gallery.textSecure} value={secret} />
      <TextField label={g("fields.readOnly")} onChangeText={setNote} readOnly testID={uiIds.gallery.textReadOnly} value={g("fields.readOnlyValue")} />
      <TextField disabled label={g("fields.disabled")} onChangeText={setNote} testID={uiIds.gallery.textDisabled} value="" />
      <TextField label={g("fields.multiline")} multiline onChangeText={setNote} testID={uiIds.gallery.textMultiline} value={note} />
    </Panel>
  );
}

export function AmountFields() {
  const { g } = useGallery();
  const { hideAmounts } = useGraphite();
  const [amount, setAmount] = useState("");
  const { state, canonical } = analyzeAmount(amount);

  return (
    <>
      <Panel>
        <AmountField
          currency="EUR"
          helper={g("amount.helper")}
          label={g("amount.label")}
          onChangeText={setAmount}
          required
          testID={uiIds.gallery.amount}
          testIDScope={uiScopes.gallery.amountClear}
          value={amount}
        />
        {/* The analyser's codes are shown for review; a product screen shows only messages. */}
        <AppText variant="secondary">{g("amount.state", { state })}</AppText>
        {canonical && !hideAmounts ? <AppText variant="secondary">{g("amount.canonical", { value: canonical })}</AppText> : null}
        <AppText variant="caption">{g("amount.hiddenNote")}</AppText>
      </Panel>
      <Panel title={g("amount.samples")}>
        <Row>
          {amountSamples.map((sample) => (
            <Button
              compact
              key={sample}
              label={sample || g("amount.emptySample")}
              onPress={() => setAmount(sample)}
              testID={optionTestId(uiScopes.gallery.amountSamples, sessionInstanceKeys.keyFor("amount_sample", sample, uiScopes.gallery.amountSamples))}
              variant="secondary"
            />
          ))}
        </Row>
      </Panel>
    </>
  );
}

export function SelectFields() {
  const { g } = useGallery();
  const [category, setCategory] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>("daily");
  const [long, setLong] = useState<string | null>(null);
  const categories = categoryKeys.map((key) => ({ key, label: g(`category.${key}`) }));
  const accounts = accountKeys.map((key) => ({ key, label: g(`account.${key}`), description: accountCurrency[key] }));

  return (
    <Panel>
      <SelectField label={g("select.category")} onChange={setCategory} options={categories} required testIDScope={uiScopes.gallery.selectCategory} value={category} />
      <SelectField label={g("select.account")} onChange={setAccount} options={accounts} testIDScope={uiScopes.gallery.selectAccount} value={account} />
      <SelectField label={g("select.long")} onChange={setLong} options={[...categories, { key: "long", label: g("demo.longSpending") }]} testIDScope={uiScopes.gallery.selectLong} value={long} />
      <SelectField disabled label={g("select.disabled")} onChange={setLong} options={categories} testIDScope={uiScopes.gallery.selectDisabled} value={null} />
      <SelectField label={g("select.loading")} loading onChange={setLong} options={[]} testIDScope={uiScopes.gallery.selectLoading} value={null} />
      <SelectField label={g("select.emptyList")} onChange={setLong} options={[]} testIDScope={uiScopes.gallery.selectEmpty} value={null} />
    </Panel>
  );
}
