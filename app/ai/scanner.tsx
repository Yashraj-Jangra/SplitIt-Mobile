import React, { useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Image,
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  Layout,
} from 'react-native-reanimated';
import {
  X,
  Camera,
  Image as ImageIcon,
  ShieldCheck,
  RotateCcw,
  Pencil,
  Calendar,
  Tag,
  ArrowRight,
  AlertCircle,
  Sparkles,
  CheckCircle2,
  FileText,
} from 'lucide-react-native';

import { THEME } from '../../src/constants/theme';
import { useAppTheme } from '../../src/contexts/theme.context';
import { useCurrency } from '../../src/contexts/currency.context';
import { haptics } from '../../src/services/haptics.service';
import {
  aiService,
  ReceiptScanError,
  ScannedReceiptResult,
} from '../../src/services/ai.service';

export default function AiReceiptScannerScreen() {
  const router = useRouter();
  const { currentAccent } = useAppTheme();
  const { currencySymbol } = useCurrency();

  const [capturedImageUri, setCapturedImageUri] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStage, setProcessingStage] = useState('Analyzing receipt...');
  const [scanResult, setScanResult] = useState<ScannedReceiptResult | null>(null);
  const [scanError, setScanError] = useState<ReceiptScanError | null>(null);

  // Editable review states
  const [merchantInput, setMerchantInput] = useState('');
  const [amountInput, setAmountInput] = useState('');

  const stageIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const clearStageInterval = () => {
    if (stageIntervalRef.current) {
      clearInterval(stageIntervalRef.current);
      stageIntervalRef.current = null;
    }
  };

  const handleProcessImage = async (uri: string) => {
    setCapturedImageUri(uri);
    setIsProcessing(true);
    setScanResult(null);
    setScanError(null);
    setProcessingStage('Preparing receipt image...');

    const stages = [
      'Scanning receipt structure...',
      'Extracting merchant & line totals...',
      'Matching category with SplitIt AI...',
    ];
    let stageIdx = 0;
    stageIntervalRef.current = setInterval(() => {
      stageIdx = (stageIdx + 1) % stages.length;
      setProcessingStage(stages[stageIdx]);
    }, 1400);

    try {
      const result = await aiService.scanReceipt(uri);
      clearStageInterval();
      haptics.confirm();
      setScanResult(result);
      setMerchantInput(result.merchant || result.description || 'Receipt');
      setAmountInput(result.amount > 0 ? String(result.amount) : '');
    } catch (err: any) {
      clearStageInterval();
      haptics.error();
      if (err instanceof ReceiptScanError) {
        setScanError(err);
      } else {
        setScanError(
          new ReceiptScanError(
            'OCR_PARSE_FAILED',
            err?.message || 'Unable to analyze receipt. Please try another image.'
          )
        );
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleLaunchCamera = async () => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        haptics.error();
        Alert.alert(
          'Camera Permission Required',
          'SplitIt needs camera permission to capture receipt photos. Please enable it in Settings.',
          [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Open Settings',
              onPress: () => Linking.openSettings().catch(() => {}),
            },
          ]
        );
        return;
      }

      haptics.tap();
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const uri = result.assets[0].uri;
        handleProcessImage(uri);
      }
    } catch (err: any) {
      haptics.error();
      setScanError(
        new ReceiptScanError(
          'IMAGE_PROCESSING_FAILED',
          err?.message || 'Could not launch device camera.'
        )
      );
    }
  };

  const handleLaunchGallery = async () => {
    try {
      haptics.tap();
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const uri = result.assets[0].uri;
        handleProcessImage(uri);
      }
    } catch (err: any) {
      haptics.error();
      setScanError(
        new ReceiptScanError(
          'IMAGE_PROCESSING_FAILED',
          err?.message || 'Could not open native photo picker.'
        )
      );
    }
  };

  const handleReset = () => {
    haptics.tap();
    setCapturedImageUri(null);
    setScanResult(null);
    setScanError(null);
    setIsProcessing(false);
    clearStageInterval();
  };

  const handleUseInExpense = () => {
    if (!scanResult) return;
    haptics.confirm();

    const finalAmount = parseFloat(amountInput) || scanResult.amount || 0;
    const finalDescription = merchantInput.trim() || scanResult.description || 'Receipt';

    router.replace({
      pathname: '/expenses/new',
      params: {
        amount: String(finalAmount),
        description: finalDescription,
        category: scanResult.category.sub,
        ...(capturedImageUri || scanResult.imageUrl
          ? { receiptImageUrl: capturedImageUri || scanResult.imageUrl }
          : {}),
      },
    });
  };

  const handleManualEntry = () => {
    haptics.tap();
    router.replace('/expenses/new');
  };

  const handleClose = () => {
    haptics.tap();
    router.back();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Header */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.circleButton}
            onPress={handleClose}
            accessibilityRole="button"
            accessibilityLabel="Close scanner"
          >
            <X size={20} color={THEME.colors.text} />
          </TouchableOpacity>

          <View style={styles.headerTitleColumn}>
            <View style={styles.headerTitleRow}>
              <Text style={styles.headerTitle}>AI Receipt Scanner</Text>
              <View
                style={[
                  styles.modeBadge,
                  { borderColor: `${currentAccent.primary}40` },
                ]}
              >
                <Sparkles size={11} color={currentAccent.primary} />
                <Text
                  style={[styles.modeBadgeText, { color: currentAccent.primary }]}
                >
                  NATIVE OCR
                </Text>
              </View>
            </View>
            <Text style={styles.headerSubtitle}>
              Smart receipt extraction powered by SplitIt AI
            </Text>
          </View>
        </View>

        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* State 1: Ready to pick or capture */}
          {!capturedImageUri && (
            <Animated.View entering={FadeInDown.duration(300)} style={styles.hubContainer}>
              <View style={styles.heroGraphicWrapper}>
                <View
                  style={[
                    styles.heroGraphicCircle,
                    {
                      borderColor: `${currentAccent.primary}30`,
                      backgroundColor: `${currentAccent.primary}10`,
                    },
                  ]}
                >
                  <FileText size={42} color={currentAccent.primary} />
                </View>
                <Text style={styles.heroTitle}>Scan & Split Bills Instantly</Text>
                <Text style={styles.heroDescription}>
                  Capture a physical receipt with your native camera or pick a receipt photo
                  from your gallery to automatically extract merchant, date, and totals.
                </Text>
              </View>

              {/* Action Cards */}
              <View style={styles.actionCardsRow}>
                {/* Camera Card */}
                <TouchableOpacity
                  style={[
                    styles.actionCard,
                    { borderColor: `${currentAccent.primary}35` },
                  ]}
                  onPress={handleLaunchCamera}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Take receipt photo with camera"
                >
                  <View
                    style={[
                      styles.actionCardIconCircle,
                      { backgroundColor: `${currentAccent.primary}20` },
                    ]}
                  >
                    <Camera size={26} color={currentAccent.primary} />
                  </View>
                  <Text style={styles.actionCardTitle}>Camera</Text>
                  <Text style={styles.actionCardSub}>Take a new receipt photo</Text>
                  <View
                    style={[
                      styles.actionCardButton,
                      { backgroundColor: currentAccent.primary },
                    ]}
                  >
                    <Text style={styles.actionCardButtonText}>Take Photo</Text>
                  </View>
                </TouchableOpacity>

                {/* Gallery Card */}
                <TouchableOpacity
                  style={[styles.actionCard, { borderColor: THEME.colors.border }]}
                  onPress={handleLaunchGallery}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Choose receipt photo from gallery"
                >
                  <View
                    style={[
                      styles.actionCardIconCircle,
                      { backgroundColor: THEME.colors.surfaceElevated },
                    ]}
                  >
                    <ImageIcon size={26} color={THEME.colors.text} />
                  </View>
                  <Text style={styles.actionCardTitle}>Gallery</Text>
                  <Text style={styles.actionCardSub}>Pick from photo library</Text>
                  <View
                    style={[
                      styles.actionCardButton,
                      {
                        backgroundColor: THEME.colors.surfaceElevated,
                        borderWidth: 1,
                        borderColor: THEME.colors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.actionCardButtonText,
                        { color: THEME.colors.text },
                      ]}
                    >
                      Choose Photo
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>

              {/* Tips Section */}
              <View style={styles.tipsBox}>
                <Text style={styles.tipsTitle}>Tips for best OCR accuracy:</Text>
                <View style={styles.tipItem}>
                  <CheckCircle2 size={14} color={THEME.colors.notification.payment} />
                  <Text style={styles.tipText}>
                    Ensure receipt text and totals are well-lit and in focus.
                  </Text>
                </View>
                <View style={styles.tipItem}>
                  <CheckCircle2 size={14} color={THEME.colors.notification.payment} />
                  <Text style={styles.tipText}>
                    Place receipt flat to avoid glare and crumpled text shadows.
                  </Text>
                </View>
              </View>
            </Animated.View>
          )}

          {/* State 2: Processing */}
          {capturedImageUri && isProcessing && (
            <Animated.View entering={FadeIn.duration(250)} style={styles.processingContainer}>
              <View style={styles.previewImageContainer}>
                <Image
                  source={{ uri: capturedImageUri }}
                  style={styles.previewImage}
                  resizeMode="cover"
                />
                <View style={styles.previewImageDimmer} />
                <View style={styles.spinnerWrapper}>
                  <ActivityIndicator size="large" color={currentAccent.primary} />
                  <Text style={styles.processingStageText}>{processingStage}</Text>
                  <Text style={styles.processingSubText}>
                    Processing high-resolution receipt image with backend OCR
                  </Text>
                </View>
              </View>
            </Animated.View>
          )}

          {/* State 3: Error */}
          {capturedImageUri && !isProcessing && scanError && (
            <Animated.View entering={FadeInUp.duration(300)} style={styles.errorContainer}>
              <View style={styles.errorCard}>
                <View style={styles.errorHeaderRow}>
                  <View style={styles.errorIconCircle}>
                    <AlertCircle size={22} color={THEME.colors.notification.critical} />
                  </View>
                  <View style={styles.errorTextColumn}>
                    <Text style={styles.errorTitle}>Scan Unsuccessful</Text>
                    <Text style={styles.errorDescription}>{scanError.message}</Text>
                  </View>
                </View>

                <View style={styles.errorActionsRow}>
                  <TouchableOpacity
                    style={[styles.errorBtn, { backgroundColor: currentAccent.primary }]}
                    onPress={() => capturedImageUri && handleProcessImage(capturedImageUri)}
                    accessibilityRole="button"
                  >
                    <RotateCcw size={15} color="#ffffff" />
                    <Text style={styles.errorBtnTextPrimary}>Retry</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.errorBtn, styles.errorBtnSecondary]}
                    onPress={handleReset}
                    accessibilityRole="button"
                  >
                    <ImageIcon size={15} color={THEME.colors.text} />
                    <Text style={styles.errorBtnTextSecondary}>Pick Another</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.errorBtn, styles.errorBtnSecondary]}
                    onPress={handleManualEntry}
                    accessibilityRole="button"
                  >
                    <ArrowRight size={15} color={THEME.colors.text} />
                    <Text style={styles.errorBtnTextSecondary}>Manual</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </Animated.View>
          )}

          {/* State 4: Review Parsed Result */}
          {capturedImageUri && !isProcessing && scanResult && (
            <Animated.View
              entering={FadeInUp.duration(320)}
              layout={Layout.springify()}
              style={styles.reviewContainer}
            >
              {/* Status Header */}
              <View style={styles.reviewStatusRow}>
                <View style={styles.verifiedBadge}>
                  <ShieldCheck size={14} color={THEME.colors.notification.payment} />
                  <Text style={styles.verifiedBadgeText}>RECEIPT PARSED</Text>
                </View>
                <View
                  style={[
                    styles.confidencePill,
                    { borderColor: `${currentAccent.primary}40` },
                  ]}
                >
                  <Sparkles size={12} color={currentAccent.primary} />
                  <Text
                    style={[styles.confidencePillText, { color: currentAccent.primary }]}
                  >
                    Verified Ledger
                  </Text>
                </View>
              </View>

              {/* Main Review Card */}
              <View style={styles.reviewCard}>
                {/* Thumbnail + Title Row */}
                <View style={styles.cardTopRow}>
                  <Image
                    source={{ uri: capturedImageUri }}
                    style={styles.receiptThumb}
                    resizeMode="cover"
                  />
                  <View style={styles.cardTopInfo}>
                    <Text style={styles.inputFieldLabel}>MERCHANT / TITLE</Text>
                    <View style={styles.textInputRow}>
                      <TextInput
                        style={styles.merchantTextInput}
                        value={merchantInput}
                        onChangeText={setMerchantInput}
                        placeholder="Merchant Name"
                        placeholderTextColor={THEME.colors.textMuted}
                        maxLength={50}
                      />
                      <Pencil size={13} color={THEME.colors.textMuted} />
                    </View>

                    <View style={styles.dateRow}>
                      <Calendar size={13} color={THEME.colors.textMuted} />
                      <Text style={styles.dateText}>
                        {scanResult.date || 'Today'}
                      </Text>
                    </View>
                  </View>
                </View>

                {/* Amount Spotlight Row */}
                <View style={styles.amountSpotlightBox}>
                  <Text style={styles.inputFieldLabel}>DETECTED TOTAL</Text>
                  <View style={styles.amountInputRow}>
                    <Text
                      style={[
                        styles.currencySymbolText,
                        { color: currentAccent.primary },
                      ]}
                    >
                      {currencySymbol}
                    </Text>
                    <TextInput
                      style={styles.amountTextInput}
                      value={amountInput}
                      onChangeText={setAmountInput}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={THEME.colors.textMuted}
                    />
                  </View>
                </View>

                {/* Category Row */}
                <View style={styles.categoryRow}>
                  <View style={styles.categoryPill}>
                    <Tag size={13} color={currentAccent.primary} />
                    <Text
                      style={[
                        styles.categoryPillText,
                        { color: currentAccent.primary },
                      ]}
                    >
                      {scanResult.category.master} › {scanResult.category.sub}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Action Buttons */}
              <View style={styles.reviewActions}>
                <TouchableOpacity
                  style={[
                    styles.primaryUseButton,
                    { backgroundColor: currentAccent.primary },
                  ]}
                  onPress={handleUseInExpense}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Use scanned values in expense"
                >
                  <Text style={styles.primaryUseButtonText}>Use in Expense</Text>
                  <ArrowRight size={18} color="#ffffff" />
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.secondaryRetakeButton}
                  onPress={handleReset}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Scan another receipt"
                >
                  <RotateCcw size={16} color={THEME.colors.text} />
                  <Text style={styles.secondaryRetakeButtonText}>
                    Scan Another Receipt
                  </Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  keyboardContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.border,
    gap: 12,
  },
  circleButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleColumn: {
    flex: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
  },
  modeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: THEME.radius.full,
    borderWidth: 1,
  },
  modeBadgeText: {
    fontSize: 9,
    fontWeight: THEME.typography.weight.bold,
    letterSpacing: 0.5,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
    marginTop: 2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 40,
  },
  hubContainer: {
    gap: 20,
  },
  heroGraphicWrapper: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
  },
  heroGraphicCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  heroTitle: {
    fontSize: 20,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
    textAlign: 'center',
    marginBottom: 8,
  },
  heroDescription: {
    fontSize: 13,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
    textAlign: 'center',
    lineHeight: 19,
    maxWidth: 320,
  },
  actionCardsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  actionCard: {
    flex: 1,
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 190,
  },
  actionCardIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  actionCardTitle: {
    fontSize: 16,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
    marginBottom: 4,
  },
  actionCardSub: {
    fontSize: 11,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
    textAlign: 'center',
    marginBottom: 14,
  },
  actionCardButton: {
    width: '100%',
    paddingVertical: 10,
    borderRadius: THEME.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionCardButtonText: {
    fontSize: 13,
    fontWeight: THEME.typography.weight.semibold,
    color: '#ffffff',
  },
  tipsBox: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    padding: 16,
    gap: 8,
  },
  tipsTitle: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.textSecondary,
    marginBottom: 4,
  },
  tipItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  tipText: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
    flex: 1,
  },
  processingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
  },
  previewImageContainer: {
    width: '100%',
    height: 380,
    borderRadius: THEME.radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: THEME.colors.border,
    position: 'relative',
    backgroundColor: THEME.colors.surface,
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  previewImageDimmer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  spinnerWrapper: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  processingStageText: {
    fontSize: 16,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
    marginTop: 18,
    textAlign: 'center',
  },
  processingSubText: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
    marginTop: 6,
    textAlign: 'center',
    lineHeight: 18,
  },
  errorContainer: {
    paddingVertical: 12,
  },
  errorCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    padding: 16,
    gap: 16,
  },
  errorHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  errorIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorTextColumn: {
    flex: 1,
  },
  errorTitle: {
    fontSize: 15,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
  },
  errorDescription: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textSecondary,
    lineHeight: 18,
    marginTop: 4,
  },
  errorActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  errorBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: THEME.radius.md,
  },
  errorBtnSecondary: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  errorBtnTextPrimary: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.semibold,
    color: '#ffffff',
  },
  errorBtnTextSecondary: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.semibold,
    color: THEME.colors.text,
  },
  reviewContainer: {
    gap: 16,
  },
  reviewStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: THEME.radius.full,
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
  },
  verifiedBadgeText: {
    fontSize: 11,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.notification.payment,
    letterSpacing: 0.5,
  },
  confidencePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
  },
  confidencePillText: {
    fontSize: 11,
    fontWeight: THEME.typography.weight.semibold,
  },
  reviewCard: {
    backgroundColor: THEME.colors.surface,
    borderRadius: THEME.radius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    padding: 16,
    gap: 16,
  },
  cardTopRow: {
    flexDirection: 'row',
    gap: 14,
  },
  receiptThumb: {
    width: 72,
    height: 72,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  cardTopInfo: {
    flex: 1,
    justifyContent: 'center',
    gap: 4,
  },
  inputFieldLabel: {
    fontSize: 10,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.textMuted,
    letterSpacing: 0.5,
  },
  textInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surfaceElevated,
    borderRadius: THEME.radius.sm,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  merchantTextInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: THEME.typography.weight.semibold,
    color: THEME.colors.text,
    padding: 0,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  dateText: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.normal,
    color: THEME.colors.textMuted,
  },
  amountSpotlightBox: {
    backgroundColor: THEME.colors.surfaceElevated,
    borderRadius: THEME.radius.md,
    borderWidth: 1,
    borderColor: THEME.colors.border,
    padding: 14,
    gap: 6,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  currencySymbolText: {
    fontSize: 26,
    fontWeight: THEME.typography.weight.bold,
  },
  amountTextInput: {
    flex: 1,
    fontSize: 32,
    fontWeight: THEME.typography.weight.bold,
    color: THEME.colors.text,
    padding: 0,
  },
  categoryRow: {
    flexDirection: 'row',
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: THEME.radius.full,
    backgroundColor: THEME.colors.surfaceElevated,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  categoryPillText: {
    fontSize: 12,
    fontWeight: THEME.typography.weight.semibold,
  },
  reviewActions: {
    gap: 10,
  },
  primaryUseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    borderRadius: THEME.radius.md,
  },
  primaryUseButtonText: {
    fontSize: 15,
    fontWeight: THEME.typography.weight.bold,
    color: '#ffffff',
  },
  secondaryRetakeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: THEME.radius.md,
    backgroundColor: THEME.colors.surface,
    borderWidth: 1,
    borderColor: THEME.colors.border,
  },
  secondaryRetakeButtonText: {
    fontSize: 13,
    fontWeight: THEME.typography.weight.semibold,
    color: THEME.colors.text,
  },
});
