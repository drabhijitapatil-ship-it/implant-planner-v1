/**
 * New Case: Loading, provisional, CBCT report and intra-oral photographs.
 */
import { THEME } from '@/constants/theme';
import React from 'react';
import { View, Text, TextInput, Image, Linking, ActivityIndicator } from 'react-native';
import { TouchableOpacity } from '@/components/Touchable';
import { Ionicons } from '@expo/vector-icons';
import api from '../../utils/api';
import GroupedDescDropdown from '../GroupedDescDropdown';
import { LOADING_TYPES } from '../../constants/checklist';
import { PROVISIONAL_GROUPED_OPTIONS } from '../../constants/singleConventional';
import { getEffectiveWorkflow, GROUP_A_PROVISIONAL_OPTIONS, GROUP_B_PROVISIONAL_OPTIONS, GROUP_C_PROVISIONAL_OPTIONS } from '../../constants/prosthesisWorkflows';
import { notify } from '../../utils/toast';
import type { NewCase } from './types';

export default function LoadingAndUploadSections({ c }: { c: NewCase }) {
  const {
    INTRAORAL_LABELS, addExtraCbct, addExtraIntraoral, authToken, cbctFiles, cbctUploadingIdx,
    formData, intraoralPhotos, intraoralUploadingIdx, isExistingImplantCase, pickCbctFileAtIndex,
    pickIntraoralAtIndex, removeExtraCbct, removeExtraIntraoral, setCbctFiles, setIntraoralPhotos,
    styles, toggleLoading, updateForm, updateIntraoralLabel,
  } = c;

  return (
    <>
            {/* ─── Loading Type ─── */}
            <View style={styles.section}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Type of Loading <Text style={{ color: THEME.colors.danger }}>*</Text>
              </Text>
              <View style={styles.chipRow}>
                {LOADING_TYPES.map((lt) => (
                  <TouchableOpacity accessibilityRole="button"
                    key={lt}
                    style={[
                      styles.chip,
                      formData.loading_type.includes(lt) && styles.chipActive,
                    ]}
                    onPress={() => toggleLoading(lt)}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        formData.loading_type.includes(lt) &&
                          styles.chipTextActive,
                      ]}
                    >
                      {lt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* iter-Feb-2026 / -B / -C — Type of Provisional
                Renders for ANY effective workflow when Immediate Loading is
                picked. Group-specific catalogue. "Other" reveals a free-text
                input below the dropdown. */}
            {getEffectiveWorkflow(
              formData.implant_procedure_type,
              formData.num_implants,
            ) !== null &&
              formData.loading_type.includes("Immediate Loading") &&
              (() => {
                const g = getEffectiveWorkflow(
                  formData.implant_procedure_type,
                  formData.num_implants,
                );
                const groupsOptions =
                  g === "SC"
                    ? PROVISIONAL_GROUPED_OPTIONS
                    : g === "A"
                      ? GROUP_A_PROVISIONAL_OPTIONS
                      : g === "B"
                        ? GROUP_B_PROVISIONAL_OPTIONS
                        : GROUP_C_PROVISIONAL_OPTIONS;
                return (
                  <View style={styles.section}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>
                      Type of Provisional{" "}
                      <Text style={{ color: THEME.colors.danger }}>*</Text>
                    </Text>
                    <GroupedDescDropdown
                      value={formData.type_of_provisional}
                      onChange={(v) => {
                        updateForm("type_of_provisional", v);
                        if (v !== "Other")
                          updateForm("type_of_provisional_other", "");
                      }}
                      groups={groupsOptions}
                      placeholder="Select a provisional…"
                      testID="type-of-provisional-dropdown"
                    />
                    {formData.type_of_provisional === "Other" && (
                      <View style={styles.fieldContainer}>
                        <Text style={styles.label}>
                          Specify Provisional{" "}
                          <Text style={{ color: THEME.colors.danger }}>*</Text>
                        </Text>
                        <TextInput accessibilityLabel="Specify Provisional"
                          style={styles.input}
                          value={formData.type_of_provisional_other}
                          onChangeText={(v) =>
                            updateForm("type_of_provisional_other", v)
                          }
                          placeholder="Enter custom provisional description"
                          multiline
                          data-testid="type-of-provisional-other-input"
                        />
                      </View>
                    )}
                  </View>
                );
              })()}

            {/* Prosthetic Treatment Plan was moved up to immediately follow Procedure
          Information (iter-134). Empty placeholder retained intentionally. */}

            {/* ─── CBCT Report Upload (Mandatory: 2 minimum) ─── */}
            {/* iter-231: skipped for Existing Implant cases — intake CBCT is
          captured directly on the implant cards instead. */}
            {!isExistingImplantCase && (
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  CBCT Report <Text style={{ color: THEME.colors.danger }}>*</Text>
                </Text>
                {cbctFiles.map((file, idx) => {
                  const isExtra = idx >= 2;
                  const baseUrl = api.defaults.baseURL || "";
                  return (
                    <View
                      key={idx}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 10,
                      }}
                      data-testid={`cbct-slot-${idx}`}
                    >
                      <View style={{ width: 30, alignItems: "center" }}>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "700",
                            color: THEME.colors.textBody,
                          }}
                        >
                          {idx + 1}
                        </Text>
                      </View>
                      <View style={{ flex: 1 }}>
                        {file ? (
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 6,
                            }}
                          >
                            {file.filename.match(/\.(png|jpg|jpeg)$/i) ? (
                              <Image
                                source={{
                                  uri: `${baseUrl}/uploads/${file.filename}?token=${authToken}`,
                                  headers: {
                                    Authorization: `Bearer ${authToken}`,
                                  },
                                }}
                                style={{
                                  width: 36,
                                  height: 36,
                                  borderRadius: 6,
                                }}
                                resizeMode="cover"
                              />
                            ) : (
                              <Ionicons
                                name="document-attach"
                                size={22}
                                color={THEME.colors.success}
                              />
                            )}
                            <TouchableOpacity accessibilityRole="button"
                              style={styles.cbctViewBtn}
                              onPress={() =>
                                Linking.openURL(
                                  `${baseUrl}/uploads/${file.filename}?token=${authToken}`,
                                ).catch(() =>
                                  notify("Error", "Could not open file"),
                                )
                              }
                              data-testid={`view-cbct-${idx}`}
                            >
                              <Text
                                style={styles.cbctViewBtnText}
                                numberOfLines={1}
                              >
                                View CBCT Report
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear"
                              onPress={() => {
                                const u = [...cbctFiles];
                                u[idx] = null;
                                setCbctFiles(u);
                              }}
                              data-testid={`remove-cbct-${idx}`}
                            >
                              <Ionicons
                                name="close-circle"
                                size={22}
                                color={THEME.colors.danger}
                              />
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <TouchableOpacity accessibilityRole="button"
                            style={styles.cbctUploadBtn}
                            onPress={() => pickCbctFileAtIndex(idx)}
                            disabled={cbctUploadingIdx === idx}
                            data-testid={`upload-cbct-${idx}`}
                          >
                            {cbctUploadingIdx === idx ? (
                              <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                            ) : (
                              <>
                                <Ionicons
                                  name="cloud-upload"
                                  size={18}
                                  color={THEME.colors.textInverse}
                                />
                                <Text style={styles.cbctUploadBtnText}>
                                  Upload CBCT Report
                                </Text>
                              </>
                            )}
                          </TouchableOpacity>
                        )}
                      </View>
                      {isExtra && (
                        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove"
                          onPress={() => removeExtraCbct(idx)}
                          data-testid={`remove-extra-cbct-${idx}`}
                        >
                          <Ionicons
                            name="remove-circle"
                            size={26}
                            color={THEME.colors.danger}
                          />
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
                <TouchableOpacity accessibilityRole="button"
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    paddingVertical: 10,
                  }}
                  onPress={addExtraCbct}
                  data-testid="add-extra-cbct-btn"
                >
                  <Ionicons name="add-circle" size={26} color={THEME.colors.success} />
                  <Text
                    style={{
                      color: THEME.colors.success,
                      fontWeight: "700",
                      fontSize: 14,
                    }}
                  >
                    Add CBCT Report
                  </Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 }}>
                  Minimum 2 CBCT Reports required. Accepted: PDF, PNG, JPG, HEIC
                  (Max 25MB each)
                </Text>
              </View>
            )}

            {/* ─── Patient Intra-oral Photograph (Mandatory: 2 minimum) ─── */}
            {/* Skipped for Existing Implant cases (consistent with CBCT). Same
          slot-based UX as CBCT but slots 0+1 have fixed labels ("Occlusal
          View" / "Lateral view/Frontal view"). Extras get an editable custom
          label. */}
            {!isExistingImplantCase && (
              <View style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                  Patient Intra-oral Photograph{" "}
                  <Text style={{ color: THEME.colors.danger }}>*</Text>
                </Text>
                {intraoralPhotos.map((file, idx) => {
                  const isExtra = idx >= 2;
                  const baseUrl = api.defaults.baseURL || "";
                  const fixedLabel =
                    idx < INTRAORAL_LABELS.length ? INTRAORAL_LABELS[idx] : "";
                  return (
                    <View
                      key={idx}
                      style={{ marginBottom: 12 }}
                      data-testid={`intraoral-slot-${idx}`}
                    >
                      {isExtra ? (
                        <TextInput
                          style={{
                            fontSize: 13,
                            fontWeight: "700",
                            color: THEME.colors.primary,
                            marginBottom: 6,
                            paddingVertical: 6,
                            paddingHorizontal: 10,
                            borderWidth: 1,
                            borderColor: THEME.colors.primaryBorder,
                            borderRadius: 8,
                            backgroundColor: THEME.colors.primarySubtle,
                          }}
                          value={file?.label || ""}
                          onChangeText={(t) => updateIntraoralLabel(idx, t)}
                          placeholder="e.g., Right buccal view"
                          placeholderTextColor={THEME.colors.placeholder}
                          editable={!!file}
                          data-testid={`intraoral-label-${idx}`}
                        />
                      ) : file ? (
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "800",
                            color: THEME.colors.primary,
                            marginBottom: 6,
                            letterSpacing: 0.3,
                          }}
                        >
                          {file.label || fixedLabel}
                        </Text>
                      ) : null}
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <View style={{ width: 30, alignItems: "center" }}>
                          <Text
                            style={{
                              fontSize: 13,
                              fontWeight: "700",
                              color: THEME.colors.textBody,
                            }}
                          >
                            {idx + 1}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          {file ? (
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 6,
                              }}
                            >
                              <Image
                                source={{
                                  uri: `${baseUrl}/uploads/${file.filename}?token=${authToken}`,
                                  headers: {
                                    Authorization: `Bearer ${authToken}`,
                                  },
                                }}
                                style={{
                                  width: 36,
                                  height: 36,
                                  borderRadius: 6,
                                }}
                                resizeMode="cover"
                              />
                              <TouchableOpacity accessibilityRole="button"
                                style={styles.cbctViewBtn}
                                onPress={() =>
                                  Linking.openURL(
                                    `${baseUrl}/uploads/${file.filename}?token=${authToken}`,
                                  ).catch(() =>
                                    notify("Error", "Could not open file"),
                                  )
                                }
                                data-testid={`view-intraoral-${idx}`}
                              >
                                <Text
                                  style={styles.cbctViewBtnText}
                                  numberOfLines={1}
                                >
                                  View Photograph
                                </Text>
                              </TouchableOpacity>
                              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear"
                                onPress={() => {
                                  const u = [...intraoralPhotos];
                                  u[idx] = null;
                                  setIntraoralPhotos(u);
                                }}
                                data-testid={`remove-intraoral-${idx}`}
                              >
                                <Ionicons
                                  name="close-circle"
                                  size={22}
                                  color={THEME.colors.danger}
                                />
                              </TouchableOpacity>
                            </View>
                          ) : (
                            <TouchableOpacity accessibilityRole="button"
                              style={styles.cbctUploadBtn}
                              onPress={() => pickIntraoralAtIndex(idx)}
                              disabled={intraoralUploadingIdx === idx}
                              data-testid={`upload-intraoral-${idx}`}
                            >
                              {intraoralUploadingIdx === idx ? (
                                <ActivityIndicator color={THEME.colors.textInverse} size="small" />
                              ) : (
                                <>
                                  <Ionicons
                                    name="cloud-upload"
                                    size={18}
                                    color={THEME.colors.textInverse}
                                  />
                                  <Text style={styles.cbctUploadBtnText}>
                                    {idx === 0
                                      ? "Upload Occlusal View Photo"
                                      : idx === 1
                                        ? "Upload Lateral/Frontal View"
                                        : "Upload Photograph"}
                                  </Text>
                                </>
                              )}
                            </TouchableOpacity>
                          )}
                        </View>
                        {isExtra && (
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Remove"
                            onPress={() => removeExtraIntraoral(idx)}
                            data-testid={`remove-extra-intraoral-${idx}`}
                          >
                            <Ionicons
                              name="remove-circle"
                              size={26}
                              color={THEME.colors.danger}
                            />
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}
                <TouchableOpacity accessibilityRole="button"
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    paddingVertical: 10,
                  }}
                  onPress={addExtraIntraoral}
                  data-testid="add-extra-intraoral-btn"
                >
                  <Ionicons name="add-circle" size={26} color={THEME.colors.success} />
                  <Text
                    style={{
                      color: THEME.colors.success,
                      fontWeight: "700",
                      fontSize: 14,
                    }}
                  >
                    Add Photograph
                  </Text>
                </TouchableOpacity>
                <Text style={{ fontSize: 12, color: THEME.colors.textMuted, marginTop: 2 }}>
                  Minimum 2 Photographs required. Accepted: PNG, JPEG, HEIC (Max
                  20 MB each)
                </Text>
              </View>
            )}
    </>
  );
}
