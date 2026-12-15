import { useState } from "react";
import { Share, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Screen } from "../src/components/Screen";
import { GradientButton } from "../src/components/GradientButton";
import { colors, spacing, typography } from "../src/constants/theme";
import { exportProgress, getDamagedCopy, importProgress, recoverDamagedProgress, useAppStore, type RecoveryMode } from "../src/store/useAppStore";
import { describeDroppedFields } from "../src/utils/recovery";

export default function BackupScreen() {
  const [content, setContent] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const storageIssue = useAppStore((state) => state.storageIssue);
  const recover = async (mode: RecoveryMode) => {
    setBusy(true);
    try {
      const dropped = await recoverDamagedProgress(mode);
      setMessage(mode === "fresh"
        ? "Started fresh. The damaged copy was kept on this device and new progress is saved again."
        : describeDroppedFields(dropped));
    } catch {
      setMessage("Could not repair saved progress. Check available storage and try again. Nothing was changed.");
    } finally { setBusy(false); }
  };
  const exportBackup = () => {
    setContent(exportProgress());
    setMessage("Backup ready. Copy all the text below to a private file, or share it. Keep it safe before replacing progress.");
  };
  const restore = async () => {
    setBusy(true);
    try {
      await importProgress(content);
      setMessage("Progress restored and saved on this device.");
    } catch {
      setMessage("Could not restore. Check the OrbitMentor backup version and contents, and available storage. Your current progress is unchanged.");
    } finally { setBusy(false); }
  };
  return (
    <Screen>
      <GradientButton label="Back to profile" onPress={() => router.replace("/profile")} variant="primary" />
      <Text style={styles.title}>Backup and restore</Text>
      <Text style={styles.copy}>Your learning progress stays on this device. This readable JSON copy includes your preferences, tasks and quiz history. It is not encrypted.</Text>
      {storageIssue === "damaged" && (
        <View testID="damaged-progress" style={styles.actions}>
          <Text style={styles.subtitle}>Damaged saved progress</Text>
          <Text style={styles.copy}>The progress saved on this device could not be read. Nothing has been deleted. Copy the damaged text first if you want to keep it, then recover what is readable or start fresh. Either way, the damaged text is also kept on this device under a separate key.</Text>
          <GradientButton label="Show damaged copy" onPress={() => { setContent(getDamagedCopy() ?? ""); setMessage("The damaged text is in the box below. Copy it to a private file if you want to keep it."); }} />
          <GradientButton label="Recover readable progress" disabled={busy} onPress={() => { if (!busy) void recover("salvage"); }} />
          <GradientButton label="Start fresh" variant="warm" disabled={busy} onPress={() => { if (!busy) void recover("fresh"); }} />
        </View>
      )}
      <View style={styles.actions}>
        <GradientButton label="Create backup" onPress={exportBackup} />
        <TextInput testID="backup-json" accessibilityLabel="Backup JSON" multiline editable={!busy} value={content} onChangeText={setContent} placeholder="Create a backup or paste one here" placeholderTextColor={colors.textDim} style={styles.input} />
        <GradientButton label="Share backup text" onPress={() => { void Share.share({ message: exportProgress(), title: "OrbitMentor backup" }).catch(() => setMessage("Sharing is unavailable. Create a backup and copy its text instead.")); }} />
        <Text style={styles.copy}>Replace progress overwrites your current profile and progress. Export your current progress first. Invalid or unsupported copies are rejected before anything changes.</Text>
        <GradientButton label={busy ? "Restoring…" : "Replace progress from backup"} onPress={() => { if (!busy) void restore(); }} />
        {!!message && <Text accessibilityRole="alert" style={styles.copy}>{message}</Text>}
      </View>
    </Screen>
  );
}
const styles = StyleSheet.create({
  subtitle: { color: colors.text, fontSize: typography.h2, fontWeight: "900" },
  title: { color: colors.text, fontSize: typography.h1, fontWeight: "900" },
  copy: { color: colors.textMuted, fontSize: typography.body, lineHeight: 24, marginTop: spacing.md },
  actions: { gap: spacing.md, marginTop: spacing.lg },
  input: { color: colors.text, borderColor: colors.textDim, borderWidth: 1, borderRadius: 12, minHeight: 180, padding: 16, textAlignVertical: "top", fontSize: 14 }
});
