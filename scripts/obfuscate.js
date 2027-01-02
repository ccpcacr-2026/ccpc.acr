/**
 * Build step: obfuscate JS + inline view HTML before Next.js build.
 * Source: _src/*.js, _src/views/*.html  →  Output: public/*.js
 */
const JavaScriptObfuscator = require('javascript-obfuscator');
const { minify }           = require('terser');
const fs   = require('fs');
const path = require('path');

// Functions referenced by name from HTML event attributes — must NOT be renamed
const RESERVED = [
  'loadNewsfeedView', '_calEventShare', '_routineBackToMe', 'openMyHome', '_clubsOverviewRoster', '_pushToggle', '_pushTest', '_commShowActivity', '_myClassOnPick',
  // app.html onclick
  'addBPRecord','addCourseRecord','closeChangeMyPassModal','closeCommEvalModal',
  'closeConfirmModal','closeDetailsModal','closeEditRoleModal','closeMobileSidebar',
  'closeModal','closeRecordsModal','closeResetPassModal','confirmChangeMyPass',
  'confirmEditRole','confirmResetPassword','launchDashboard','loadDefaultView','loadMyCommittees',
  'loadInventoryView','loadInventoryAdminView','loadMyClassView','loadSystemView','logout','toggleMobileAccountMenu','openChangeMyPassModal','openMobileSidebar','openMyProfile','switchToStudentPortal',
  'saveDeviceClassAssignment','openMyClassAttendanceReport','generateMyClassAttendanceReport','exportMyClassAttendanceReportCsv','_mcaSetMode','saveAbsentFeeSetting','loadTodaysAttendance',
  'openMyStudentsAttendance','_openMyStudentStatusPicker','_setMyStudentStatus','_revertMyStudentStatus',
  '_toggleMyStudentPresence','_markAllMyStudentsPresent','_setMyStudentsFilter','_filterMyStudentsSearch',
  '_saveMyStudentsChanges','_discardMyStudentsChanges',
  'openMyClassRoster','_renderMyClassRoster','_myClassSetRosterSort',
  '_mcaOpenStudentPassEvents','_mcaOpenAllPassEvents',
  'renderMobileHomeGrid','_mobileTopBarNavClick','_openStudentPortalMobileMenu',
  'switchRecordsTab','toggleSidebar',
  // Inventory Admin (native port of ccpc-inventory) — onclick-referenced
  'switchInvAdminTab','openInventorySettingsEntity','openInventoryEntityForm',
  '_invOpenMobileSection','_invShowMobileGrid','_invSettingsShowMobileGrid','_invExitToTopGrid','_invSettingsExitToGrid',
  'saveInventoryEntityForm','closeInventoryEntityForm','deleteInventoryEntityRow',
  'openInventoryImportModal','closeInventoryImportModal','updateInventoryImportSample','exportInventoryEntity',
  'previewInventoryImport','confirmInventoryImport','downloadInventorySampleTemplate',
  '_invSettingsSearchInput',
  'openInventoryProductDetail','openInventoryDistributeFor','openInventoryDistributeForm',
  'loadInventoryDistributeList','_invDistributeSearchInput',
  '_invDistributeToggleSelect','_invDistributeToggleAll','_invDistributeDeleteSelected',
  '_invOpenDistributeEditModal','_invSaveDistributeEdit',
  '_invSettingsToggleSelect','_invSettingsToggleAll','_invSettingsDeleteSelected',
  'loadInventoryReportsPanel','_invSelectReport','_invGenerateReport','_invExportReport',
  'openInventoryQuickProductModal','selectInventoryRegistryProduct','submitInventoryRegistry',
  'selectInventoryDistributeProduct','submitInventoryDistribution','_invClearDistProduct',
  '_invOnDistRecipientTypeChange','_invUpdateDistNotifyPreview','_invHandleVoucherPhotoSelect',
  '_invOpenCustomConsumerModal','_invSelectDistConsumer','_invClearDistConsumer',
  '_invSelectHrCommittee','_invOnChairmanOverrideChange',
  '_invOpenProductQuickView','_invEditProductFromQuickView','_invProductSortChange',
  '_invOpenStockImportModal','_invConfirmStockImport','_invDistributeDeleteOne','_invDownloadStockImportSample',
  '_invRegistryListSearch','_invOpenRegistryEditModal','_invCloseRegistryEditModal','_invSaveRegistryEdit','_invDeleteRegistryEntry',
  'loadInventoryHistoryPanel','loadInventoryAuditLog','_invEditDistributionFromHistory',
  '_invReviewRegistryEntry','_invRestoreRegistryEntry','_invRecreateDistribution',
  'loadAnnouncementsView','_annToggleTarget','_annToggleRecording','_annSaveAnnouncement','_annToggleActive','_annDeleteAnnouncement',
  '_annEditAnnouncement','_annCancelEdit','_annLoadLog',
  '_annSetType','_annSetStudentMode','_annLookupStudentId','_annOnPickClassChange','_annOnPickFilterChange',
  '_annSetListFilter','_annPickRosterStudent','_annClearPickedStudent',
  // SMS Export — Dynamic SMS CSV builder for the sms.cloudcampus24.com gateway
  'loadSmsExportView','_smsExpCanUse','_smsExpRemind','_smsExpOnClassChange','_smsExpAddFromRoster','_smsExpAddByStudentId',
  '_smsExpToggleRow','_smsExpSetPhoneSource','_smsExpRemoveRow','_smsExpSelectAll','_smsExpClearAll','_smsExpDownloadCsv',
  '_smsExpInsertToken','_smsExpTemplateInput','_smsExpSelectTemplate','_smsExpSaveTemplate','_smsExpDeleteTemplate',
  'loadUserPermsPanel','saveUserModulePermission','removeUserModulePermission',
  '_prItSaveSettings','_prItOpenProfileForm','_prItCloseProfileForm','_prItSaveProfile','_prItDeleteProfile','_prItRefreshPreview',
  '_prOpenFieldForm','_prCloseFieldForm','_prToggleCalcModeFields','_prSaveField','_prDeleteField',
  '_prOpenFieldConditions','_prCloseFieldConditions','_prToggleFieldApplicableRole','_prToggleFieldApplicableCategory',
  '_prLogicWrapInIf','_prLogicRemoveIf','_prLogicSetJoin','_prLogicAddCondition','_prLogicRemoveCondition',
  '_prLogicSetConditionSource','_prLogicSetConditionOp','_prLogicSetConditionValue',
  '_prLogicSetConditionValueKind','_prLogicSetConditionValuePercent','_prLogicSetConditionValuePercentValue',
  '_prLogicSetConditionSourcePercent','_prLogicSetConditionSourcePercentValue',
  '_prLogicAddTerm','_prLogicRemoveTerm','_prLogicSetTermKind','_prLogicSetTermConst','_prLogicSetOp',
  '_prLogicSetTermPercent','_prLogicSetTermPercentValue',
  '_prSaveLogicTree','_prClearLogicTree',
  '_prSetFieldsCategoryFilter','_prOpenFieldValues','_prCloseFieldValues','_prSetFieldValuesMode','_prSaveFieldValue','_prOpenFieldValuesImport',
  '_prFvSetSearch','_prFvToggleNonZeroOnly',
  '_prFvToggleRowSelected','_prFvToggleSelectAllVisible','_prFvBulkApply',
  '_prRenderSpecialAllowancesList',
  '_prOpenConditionRuleForm','_prCloseConditionRuleForm','_prToggleConditionThenFields','_prSaveConditionRule','_prDeleteConditionRule',
  '_prOpenGradeForm','_prCloseGradeForm','_prSaveGrade','_prDeleteGrade','_prSelectGrade','_prSaveGradeField','_prToggleGradeConditionalField',
  '_prSelectPerson','_prSavePersonSetup','_prSavePersonFieldOverride','_prTogglePfoReferenceMode','_prRenderPfoStepOptions',
  '_prSwitchMpoBillInstitution','_prToggleMpoBillRates','_prExportMpoBillPdf','_prSaveMpoIndexInline','_prSaveMpoBillField',
  '_prRemoveMpoBillPerson','_prSaveMpoGradeField','_prSyncMpoAmount','_prLiveUpdateMpoBasic','_prLiveUpdateMpoArrear',
  '_prOpenGlobalTablesModal','_prLoadExternalTableColumns','_prSaveGlobalTableRow',
  '_prOpenStatutoryForm','_prCloseStatutoryForm','_prToggleStatutoryCalcFields','_prToggleStatutoryEmployerFields','_prSaveStatutoryItem','_prDeleteStatutoryItem',
  '_prOpenBonusForm','_prCloseBonusForm','_prSaveBonusPayment','_prDeleteBonusPayment',
  '_prOpenAddBonusForm','_prCloseAddBonusForm','_prSetBonusScope','_prSetBonusAmountMode','_prSetBonusMergeMode','_prSaveBulkBonus',
  '_prOpenLeaveForm','_prCloseLeaveForm','_prSaveLeaveDeduction','_prDeleteLeaveDeduction','loadMyPayslipsView',
  '_prOpenStoppageForm','_prCloseStoppageForm','_prSaveStoppage','_prDeleteStoppage',
  '_prOpenBusFareForm','_prCloseBusFareForm','_prSaveBusFareEntry','_prDeleteBusFareEntry',
  '_prSuggestFromLeaveRequests','_prPrefillLeaveFromRequest','_prExportBankFile','_prExportCategoryTemplates','_prExportAcquittanceRollPdf',
  '_prOpenImportModal','_prCloseImportModal','_prHandleImportFile','_prOpenBulkFieldValuesImport',
  '_prDownloadImportSample','updatePayrollImportSample','_prConfirmImport',
  '_prSelectSection','_prOpenSectionForm','_prCloseSectionForm','_prSaveSection','_prDeleteSection','_prOnSectionFieldChange','_prOnSectionCalcStyleChange',
  '_prOpenSectionEntryForm','_prCloseSectionEntryForm','_prSaveSectionEntry','_prUpdateSectionEntryStatus','_prDeleteSectionEntry','_prSetSectionEntryMode',
  '_prSEntryRecalcFromMonths','_prSEntryRecalcFromAmount','_prSEntryRecalcTotal',
  '_prRunPayroll','_prSelectRun','_prSubmitRunForApproval','_prApproveRun','_prDeleteRun','_prRevertRunToDraft',
  '_prLockRun','_prUnlockRun',
  '_prBulkAddAllStaff','_prLoadExportColumns','_prSetExportFormat','_prSetAllHeaderRotation','_prAutoFitColumnsToPage','_prSetAllAlign','_prRemoveExportColumn','loadPayrollAuditLog',
  '_prSelectRemarksLog','_prDeleteRemarksLog','_prSaveRemarksToLog','_prToggleMyPayslip',
  '_prSetExportPersonMode','_prRenderPersonSelectionPicker','_prToggleExportPersonCategory','_prToggleExportPersonIndividual',
  '_prLoadExportTemplatesList','_prSaveExportTemplate','_prApplyExportTemplate','_prDeleteExportTemplate',
  '_prPreviewColumnDrop','_prSelectFormatColumn','_prPreviewDragKey','_prResetColumnOrderToSheet','_prStartColumnResize',
  '_prOnVcTypeChange','_prVcAddSegment','_prVcRemoveSegment','_prVcUpdateSegment','_prVcAddRule','_prVcRemoveRule','_prVcUpdateRule',
  'loadPayrollMpoTab','_prRenderMpoLockBar','_prLockMpo','_prUnlockMpo',
  '_prSetExportBorderStyle','_prAddGroupTotalColumn','_prOnGroupSelectChange','_prSetExportSummaryRowStyle','_prSetExportGroupStyle',
  '_prFoldColumnInto','_prExtractFoldedColumn','_prToggleFoldRemarkEditor','_prSetFoldRemarkDefault',
  '_prAddFoldRemarkRule','_prUpdateFoldRemarkRule','_prRemoveFoldRemarkRule',
  '_prOpenAutoRemarkForm','_prCloseAutoRemarkForm','_prSetAutoRemarkKind','_prSaveAutoRemarkRule','_prDeleteAutoRemarkRule',
  '_prToggleColumnMergeSelect','_prClearMergeSelection','_prMergeSelectedAsSum',
  '_prOpenDesignationCategoryMapper','_prSaveDesignationCategoryMap','_prApplyDesignationCategoryMapToAllStaff',
  '_prOpenCategoryTreeManager','_prAddCategoryGroup','_prRenameCategoryGroup','_prDeleteCategoryGroup',
  '_prAddCategorySubgroup','_prRenameCategorySubgroup','_prDeleteCategorySubgroup',
  '_prAddPayStep','_prDeletePayStep','_prSaveGradeStepValue',
  '_prRenderPersonStepOptions','_prUpdateFieldIncrementWarning',
  '_prShowFieldSummary','_prHideFieldSummary',
  '_prToggleGradesEditMode','_prUnlockPayScaleCell','_prRelockPayScaleCell','_prSwitchGradesSubtab',
  '_prPreviewConversion','_prApplyConversion',
  '_prOpenProjection','_prCloseProjection','_prApplyStage',
  '_prLoadUpgradeSuggestions','_prStepUpGrade','_prRecordPriorUpgrade',
  '_prEditTimeScaleCount','_prSaveTimeScaleCount',
  '_prOpenCalcPicker','_prPickCalcPerson',
  '_prOpenPriorBulk','_prClosePriorBulk','_prFilterPriorBulk','_prPriorBulkQuickFill','_prPriorBulkRowChanged','_prSavePriorBulk',
  '_prSwitchFieldsMainTab','_prOpenRoleDefaultsPanel','_prSaveRoleDefaultPercent',
  '_prSwitchGradeSystem','_prOnPersonPayTypeChange',
  '_prOpenAddPersonModal','_prApOnPayTypeChange','_prApRenderStepOptions','_prSaveNewPerson',
  '_prOpenStepUpgradeModal','_prToggleAllStepUpgrade','_prReviewStepUpgrade','_prApplyStepUpgrade',
  '_prUndoStepUpgrade','_prDismissStepUpgradeUndo',
  '_prOpenPayslipPreview','_prRefreshPayslipPreview','_prSaveSinglePersonFieldValue',
  '_prToggleShowAbandoned','_prSetPersonActive',
  '_prAddVirtualColumn','_prEditVirtualColumn','_prCloseVirtualColumnForm','_prSaveVirtualColumn','_prExportExcel','_prExportPdf',
  '_prSetExportSplitByGroup','_prSetExportRowDesign','_prSetExportSort','_prResetExportRowOrder',
  '_prRowDragStart','_prRowDragOver','_prRowDragEnd','_prRowDrop',
  '_invSelectResponsiblePerson','_invClearResponsiblePerson',
  // Analyse SSC Result — onclick-referenced
  'loadSscResultAnalysisView','handleSscPdfFile','handleSscRosterFile','generateSscResultExcel',
  // view HTML onclick
  'loadAiAgentView','loadHelpChatView','addAttributeRow','addBankRow','addChildInfoRow','addCountryRow','addDiseaseRow','parentStatusChange','addEduRow',
  'addFamilyRow','addInlawRow','addLanguageRow','addSiblingRow','bulkCreateFromProfiles',
  'enableProfileEdit','lockProfileEdit','printPersonnelForm','refreshProfileList',
  'setProfileFontSize','switchHRTab','switchProfileTab','toggleProfileMode',
  // dynamic HTML onclick in app.js
  '_insertMention','cancelChatReply','closeCommChat','closeCommitteeEdit',
  'deleteBPRecord','deleteCourseRecord','deleteMyChatMessage','deleteUser',
  'editRole','loadPermissionsPanel','openCommChat','openCommEvalModal',
  'openCommitteeEdit','openDetailsModal','openModal','openRecordsModal',
  'openTraceReport','removeRow','resetPassword','saveCommitteeEdit',
  'savePermRow','saveSettings','sendCommitteeChatMessage','setChatReply',
  'switchAdminTab','switchSysTab','hubGo','toggleAliasPanel','toggleEval',
  'openClassTeacherSyncModal','closeClassTeacherSyncModal','saveClassTeacherSync','_copyUnfilledRolls',
  'openSubmissionStatusModal','closeSubmissionStatusModal','_toggleAdminSubRosterFilter','_clearAdminSubRosterFilters','_copyAdminUnfilledRolls',
  'exportClassTeacherList','_ctSyncFilterOptions','_ctSyncPick','_ctSyncClear','_ctSyncBlur',
  // dynamic HTML non-onclick event handlers (oninput / onkeydown / onblur / onchange)
  '_onChatInput','_onChatKeydown','_saveAliases',
  'filterPermTable','filterProfileList','filterUserList',
  'markPermRowDirty','submitCommEval','syncWeights',
  'togglePermChip','toggleSelectAllProfiles','updateBulkSelCount',
  // committee edit — used via JS event listeners on dynamically created elements
  '_renderEditMembers','_editMemberIds',
  // global entry points
  'google','lucide','debounceProgressUpdate','updateProfileProgress',
  'handlePhotoSelect','removePhotoPreview',
  // notifications + users directory + committee extras
  'openNotificationsPanel','loadNotificationsView','loadUsersDirectory',
  'markAllNotificationsRead','markNotifRead','duplicateCommittee','attachDirectFile','attachCommitteeFile','deleteCommittee','closeCommitteeActivity',
  // direct messaging + user directory extras
  'filterUserDirectory','setUserDirSort','openDirectMessage','closeDirectMessage','sendDirectMessage',
  // messaging center
  'loadMessagesView','openMessagesPanel','openConversation','backToMessageList',
  'sendMessageInThread','filterMessagePeople','deleteDirectMsg','refreshMessagesBadge',
  'openNewMessage','closeNewMessage','filterNewMessage','_broadcastTyping',
  // combined login + background profile sections
  'loginAndGetProfile','getMyProfileSections',
  // class teacher sync (google.script.run RPC names, exec/route.js)
  'previewClassTeacherSync','applyClassTeacherSync',
  // appearance / theme
  'applyThemePreset','previewCustomTheme','saveCurrentTheme','changeFontScale','previewCustomSidebar','changeFontFamily',
  // committee archive
  'archiveCommittee','unarchiveCommittee','toggleArchivedView',
  // routine / class adjustment ("Cut & Toss")
  'loadRoutineView','_onRoutineShortnameChange','_openAdjustModal',
  '_confirmAdjustment','_openDailySetupPrompt','_generateAdjustmentPdf','_printAdjustmentsList','_adjPrintClose','_adjPrintGo','_printWeeklyRoutine','_wkCountRun','_wkCountPreset','_wkCountPrint',
  '_rbOpenRoutinePrintTool','_rbParseCsvClick','_rbPrintClassRoutines','_rbPrintPersonalRoutines','_rbPublishClick',
  '_rbCsvFileChange','_rbPullCsvClick','_rbDownloadCsv',
  '_setRoutineMode','_selectAdjustTeacher','_toggleAdjustmentsList','_loadMyRoutinePeriods',
  '_confirmDailySetup','_openWeeklyRoutineModal','_setRoutineViewMode','_openPdfHistoryModal',
  '_setRoutineSection','_openArchiveModal','_openClassRoutine', '_routinePickDay', '_routineStepWeek','_classRoutinePick','_printClassRoutine','_loadArchiveDay','saveRoutineSettings','_setRoutineTopTab',
  'saveModuleVisibility',
  // lesson plan (My Lesson Plan) — list/form/curriculum/favorites/excel
  'loadSyllabusView','loadMarksEntryView','loadHrAdminView', '_lpMathPreviewSoon','loadDistributionView','loadLessonPlanView','_lpSetScope','_lpLoadList','_openLessonPlanForm',
  '_lpOnFilterChange','_lpClearFilters',
  '_lpOnOwnerChange','_lpOnOwnerSearchInput','_lpClearOwnerFilter',
  '_lpOpenReassignOwner','_lpConfirmReassignOwner',
  'loadLessonPlanDuplicatesView','_lpDupToggle','_lpDupToggleGroup','_lpDupToggleAll','_lpDupDeleteOne','_lpDupDeleteSelected',
  '_lpCleanupRefNumbers',
  '_lpListToggleSelect','_lpListToggleAll','_lpListDeleteSelected',
  'loadTextbooksView','_tbSetClass','_sylSetLevel',
  '_closePdfViewer','_tbOpenBook','_sylOpenDoc','_tbOpenPublication',
  '_lpToggleFavorite','_openCurriculumFormById','_lpDownloadTemplate','_lpHandleExcelUpload','_lpDuplicatePlan',
  '_deleteLessonPlanForm','_openCurriculumForm','_saveLessonPlanForm',
  '_curAddLectureRow','_saveCurriculumForm',
  '_lpOnClassChange','_lpLoadChapterOptions','_lpOnChapterSelect','_lpOnChapterOtherInput','_lpUpdatePhaseSummary',
  '_lpOnManualLessonInput','_lpToggleLessonNumber','_lpAddChapterBlock','_lpRemoveChapterBlock',
  'loadLessonPlanBulkImportView','_lpBulkDownloadTemplate','_lpBulkPreview','_lpBulkConfirmImport','_lpBulkCopyPrompt','_lpBulkReadPaste',
  '_lpGenerateWithAi','_saveAiActiveModel','_saveAiProviderKey','_clearAiProviderKey','_loadAiUsageLog',
  '_lpAttachYoutubeVideo','_lpIgnoreYoutubeVideo','_lpRemoveYoutubeVideo',
  'loadLessonPlanJsonImportView',
  '_lpCopyNotebookPrompt','_lpJsonPreview','_lpJsonConfirmImport',
  '_lpJsonTogglePair','_lpJsonBulkSelect','_lpJsonAutoTranslate',
  '_lpJsonEditItem','_lpJsonCloseEditModal','_lpJsonSaveEditedItem','_lpJsonOnFallbackClassChange',
  '_notifNavigate',
  // forum module — posts/replies/reactions/mentions/photos/files
  'loadForumView','_forumOpenComposer','_forumSetFilter','_forumCloseComposer','_forumSelectType',
  '_forumOnComposerInput','_forumInsertMention','_forumRemoveTag','_forumHandlePhotoSelect',
  '_forumRemoveComposerPhoto','_forumHandleFileSelect','_forumRemoveComposerFile','_forumSubmitPost',
  '_forumLoadMore','_forumToggleMenu','_forumEditPost','_forumDeletePost','_forumPinPost',
  '_forumShowAuthor','_showPersonCard','_mySubjectNames','_forumOpenLightbox','_forumCloseLightbox','_forumTogglePicker','_forumReact','_forumToggleReplies',
  '_forumCopyPost','_forumShowReplyBox','_forumSubmitReply',
  '_forumSetSection','_forumSetSort','_forumOnSearchInput',
  '_forumAudienceSetMode','_forumAudienceSearchStudents','_forumAudienceToggleStudent',
  'loadStudentMessageHistoryView','_studentMsgOpenThread',
  // inventory chain-of-custody
  '_invMarkNotifRead','_invOpenDistModal','_invCloseDistModal','_invSubmitDistribution',
  '_invRenderRecipientOptions','_invUpdateNotifyPreview',
  // student detail panel (My Class)
  'openStudentProfile','closeStudentProfile',
  // class-wide tab data table (My Class)
  'openClassTabTable','closeClassTabTable',
  // native admin-console port (retiring the student-admin.html iframe)
  'toggleAdminSubnav','loadStudentPortalView','loadAdminAccessView','loadAdminStudentsView',
  'saveAdminTabVisibility','openFieldCategoryEditor','saveFieldCategoryFromEditor',
  'deleteFieldCategoryConfirm',
  // Unified Staff Access & Roles panel (Field Category + Class-Wide + Class
  // Teacher, one shared staff picker)
  'filterStaffAccess','selectStaffAccessUser','_syncSaCatEditCheckbox','_toggleSaCatScope',
  'saveSaFieldCategories','_toggleAllSaCwa','saveSaClassWideAccess','saveSaTabAccess',
  '_saCtUpdateDraftBase','_saCtUpdateDraftExtra','_saCtAddCombo','_saCtRemoveCombo','_saCtSaveAssignment',
  'searchStudentsAdmin','toggleAllStudentRows','updateStuSelectedCount',
  'openBulkEditModal','submitBulkEdit','downloadByCategoryAdmin',
  // Students screen: Advanced Filters (AND/OR condition groups, per-field
  // operators incl. has/no-value + is-any-of) and the Columns picker.
  '_stuAdvTogglePanel','_stuAdvAddGroup','_stuAdvRemoveGroup','_stuAdvAddCondition','_stuAdvRemoveCondition',
  '_stuAdvSetField','_stuAdvSetOperator','_stuAdvSetJoiner','_stuAdvToggleChipValue','_stuAdvClearAll',
  '_stuAdvApply','_stuAdvRefreshRoster','_stuAdvLoadAllIfNeeded','_stuAdvPrevPage','_stuAdvNextPage',
  '_stuColPickerToggle','_stuColSetVisible','_stuColSelectAll','_stuColSelectNone','_stuAdvRenderPanel',
  // Fees tab native port
  'loadAdminFeesView','switchFeesTab','openFeeTypeEditor','saveFeeTypeFromEditor',
  'deleteFeeType','saveFeeStructure','deleteFeeStructure','generateClasswiseFees',
  'generateIndividualFee','openLateFeeEditor','saveLateFeeRuleFromEditor',
  'deleteLateFeeRule','loadStudentFees','promptRecordPayment','saveFeeDiscount',
  'loadDefaultersList','saveFeeAccount','recordAccountTransaction',
  // Fees chart (the Fee Structures grid) + remission
  '_fcSetMode','_fcLoadChart','_fcSetFilter','_fcToggleOnlyFilled','_fcSyncFeeTypes',
  '_fcExportChart','_fcOpenImport','_fcCloseImport','_fcConfirmImport',
  '_fcRecalc','_fcSaveCell','_fcMobileOpen','_fcMobileBack',
  '_fcPreviewRemission','_fcRemLineChanged','_fcSaveRemission','_fcResetRemission','_fcDeleteRemission',
  '_fcOpenStudentPicker','_fcCloseStudentPicker','_fcRunStudentSearch','_fcPickStudent',
  '_feesSetupTab','_feesOpsLoad',
  // Attendance tab native port
  'loadAdminAttendanceView','switchAttendanceTab','loadAttendanceReport',
  'markManualAttendance','openAttendanceDeviceEditor',
  '_attOnClassChange','_attSetStatus','_attSaveChanges','_attDiscardChanges',
  'saveAttendanceDeviceFromEditor','deleteAttendanceDevice','loadPunchLog',
  'loadTodayOverview','saveDeviceConfig','_dhFilterDevices','_dhCommandModeChange','_dhSendCommand',
  // Exams tab native port (Term/Class-Pattern/Subject/Components/Exam-Pattern
  // /Exam/Entry-Setup/Marks/Result rebuild)
  'loadAdminExamsView','switchExamsTab',
  'saveExamTerm','archiveExamTerm',
  'saveClassPattern','saveClassPatternMap','renameClassPattern','manageClassPatternSubjects','deleteClassPattern',
  'toggleAllClassPatternRows','_updateClassPatternSelectedCount','bulkApplyClassPattern',
  'saveSubject','deleteSubject','saveSubjectPatternMap','toggleAllSubjectsForPattern',
  'scmAddClass','scmRender','scmManageSubjects','scmManageParts','scmShowGrid','scmSetField','scmRenameSubject','scmRemoveSubject',
  'scmToggleClass','scmExpandAll','scmOpenWeights','scmSaveWeights','scmApplyPartToAll','scmPartActive','scmPartDelete','scmOpenClassCopy','scmDoClassCopy','scmSavePart','scmOpenScope','_scmScopeClassChanged','_scmScopePreview','scmSaveScope','scmOpenCopy','scmDoCopy','scmEditSubject','scmSaveSubjectEdit',
  'scmRenameClass','scmDeleteClass','scmAddSubject','scmDeleteSubject','scmRenamePart','scmDeletePart','scmAddPart',
  '_toggleSubjPatternTarget','copySubjectSelectionToSelected',
  '_toggleBulkAssignSelection','_filterBulkAssignList','bulkAssignSubjectsToPatterns',
  'loadSubjectComponentsSetup','toggleCsmsSubject','updateSubjectComponent',
  'deleteSubjectComponent','addSubjectComponent','_toggleCsmsSelected','copyComponentsToSelected','toggleAllCsmsSelected',
  'addSubjectToPattern','removeSubjectFromPattern',
  'saveExamPattern','duplicateExamPattern','deleteExamPatternTemplate','editExamPattern','cancelExamPatternEdit','editExamGroup','cancelExamGroupEdit','examGroupAction','rbInit','rbApplyTemplate','rbSaveTemplate','rbDeleteTemplate','rbAddSource','rbRemoveSource','rbSetSource','rbPrepare','rbExport', 'rbTabulation','rbPrint','_rbRenderSources','rcAddAllParts','rbEditTemplateClasses','rbSaveTemplateClasses','_rbFillTemplateSelect','rsOpenDesigner','rsCloseDesigner','rsSwitchPage','rsSetPage','rsSetZoom','rsResetPage','rsAddBlock','rsDeleteBlock','rsDuplicateBlock','rsOrderBlock','rsSetProp','rsToggleList','rsInsertField','rsPrintCards','rsPrintTabulation','rcRenderBuilder','rcDragStart','rcDrop','rcSetFmt','rcSetLabel','rcRemove','rcDuplicate','rcResetColumns','rcAdd','rcEdit','rcSetV','rcAddRule','rcRemoveRule','rcSetRule','rcInsertToken','rcSetEdit','rcSetItem','rcAddItem','rcMoveItem','rcRemoveItem','rcToggleBlockSubject','rcSetItemFmt','rcSetItemFmtVal','rcSaveEditor','rcSetPop','rcAddFilter','rcRemoveFilter','rcSetFilter','rcAddSort','rcRemoveSort','rcSetSort','_rcRenderEditor','_rcPathLabel','rcPickPath','rcTypeLabel','rsInfoAddField','rsInfoMove','rsInfoRemove','rsSigUpload','rsSigRename','rsSigRemove','rsSigAddRule','rsSigSetRule','rsSigRemoveRule','rsSetMarksXItems','toggleExamGroup','expandAllExamGroups','toggleExamPartOpen','setExamPartsOpen','meOpenSheet','meToggleManual','_meLoadCards','_meRenderCards','srOpen','srRender','srSync','srMapCode','stPanel','stRender','stToggleClass','stExpandAll','stSync','stMapShort','stSetTeacher','scmLoadTeachers',
  'saveExamSetup','toggleExamSetupLock','toggleExamSetupArchive','openDuplicateExamModal','deleteExamSetup',
  'loadEntrySheetsSetup','bulkToggleEntrySheetsForClass','assignOneEntrySheet','toggleOneEntrySheet',
  'loadExamTerms','loadExamSetupList',
  'loadMarksEntryOptions','_populateMarksComponentSelect','_populateMarksSectionSelect',
  'loadMarksEntry','saveMarksEntry',
  'processExamResult','toggleResultBreakdown',
  'saveGradeScale','deleteGradeScale',
  'saveBoardExamRecord',
  '_exSeatRoomBuildingSelectChange','_exSeatRoomSave','_exSeatRoomEdit','_exSeatRoomDelete',
  '_exSeatRunAllocation','_exSeatClearAllocation','_exSeatPrintSignatureSheet','_exSeatPrintRoomList',
  // Timetable (uploaded Routine Plotter CSV) — onclick/onchange-referenced
  '_ttHandleFile','_ttLoadClassRoutine','_ttLoadPersonalRoutine','_ttPrintClassRoutine',
  '_ttPrintPersonalRoutine','_ttPrintAllInline',
  // Payroll tab native port
  'loadAdminPayrollView','switchPayrollTab','saveSalaryStructure','runPayroll',
  'approveLeave','_prRefreshPersonLivePreview',
  // Grade/Step History CRUD + Designation edit + change-confirmation popup —
  // onclick/onchange-referenced
  '_prOpenGradeHistoryForm','_prCloseGradeHistoryForm','_prSaveGradeHistoryForm',
  '_prDeleteGradeHistoryRow','_prGhRenderStepOptions','_prHistoryLogRespond',
  // Export Row Order — per-Payroll-Group tabs + per-group lock — onclick-referenced
  '_prSetExportOrderTab','_prLockExportOrder','_prUnlockExportOrder',
  // Accounts Admin — TallyPrime-modern menu bar + Import/Export/Print — onclick-referenced
  '_acInertMenuItem','_acOpenImportModal','_acExportCurrentScreen','_acPrintCurrentScreen',
  '_acCloseImportModal','_acSetImportTarget','_acHandleImportFile','_acDownloadImportSample',
  '_acUpdateImportSample','_acConfirmImport','_acConfirmXmlImport',
  // Payroll Groups ("Group Maker") — onclick/onchange/oninput-referenced
  '_prSetExportSplitByPayrollGroup','_prOpenPayrollGroupsManager','_prClosePayrollGroupsManager',
  '_prSelectPayrollGroup','_prDeletePayrollGroup','_prAddPayrollGroup',
  '_prTogglePayrollGroupDesignation','_prTogglePayrollGroupMember',
  '_prSaveGroupDesignations','_prSaveGroupMembers','_prRenamePayrollGroup','_prRenderPayrollGroupEditor',
  // Accounts Admin (Tally replacement) — onclick/onchange-referenced
  'loadAccountsAdminView',
  '_acOpenGroupForm','_acCloseGroupForm','_acSaveGroup','_acDeleteGroup',
  '_acOpenLedgerForm','_acCloseLedgerForm','_acSaveLedger','_acDeleteLedger',
  '_acAddVoucherEntryRow','_acVoucherRecalc','_acOpenVoucherForm','_acCloseVoucherForm','_acSaveVoucher','_acDeleteVoucher',
  '_acLoadVouchers','_acLoadTrialBalance',
  // TallyPrime-emulation screen stack — onclick/onmouseenter-referenced
  '_acPop','_acNavTo','_acCrumb','_acChartSetFilter','_acLsPick','_acGo','_acActivateMenuItem','_acMenuHover','_acOpenVoucherScreen','_acAccept','_acMobileGo','_acActivateGatewayItem',
  // Create > Bill screen + its chequebook-range picker on the Ledger modal
  '_acBillOnAccountChange','_acBillRefreshNumber','_acBillShowGroup','_acBillRecalcWords',
  '_acAddChequeRange','_acDeleteChequeRange',
  // Gateway > Chequebooks screen (per-account ranges, second entry point)
  '_acCbAddRange','_acCbDeleteRange','_acCbMarkWasted','_acCbUnmarkWasted','_acCbToggleBills',
  // Transport tab native port (incl. Bus/GPS Config)
  'loadAdminTransportView','switchTransportTab','saveTransportRoute',
  'loadRegistrationAdminView','toggleRegAdminFilter','clearRegAdminFilters','_regAdminDownloadZip','_regAdminRender','_regAdminBulkUpload',
  '_regAdminSetNameTemplate','_regAdminUpdateNamePreview',
  'loadOmrResultsView','_omrOnKeyFiles','_omrOnCsvFiles','_omrRemoveKeyFile','_omrRemoveCsvFile',
  '_omrPreview','_omrUpload','_omrTogglePublish','_omrDeleteBatch','_omrOnClassChange',
  '_omrShowFullPreview','_omrToggleHistory','_omrSaveScoringRuleDefault',
  '_omrToggleRescorePanel','_omrApplyRescore',
  '_gfAddMemberDirect','_gfRemoveMemberDirect','_gfForceAcceptInvite','_gfCancelInviteDirect',
  'saveTransportVehicle','saveTransportPickupPoint','saveTransportFeeMaster',
  'toggleGPPassword','saveGPConfig','verifyGPConnection','addBusRow',
  'checkBusStatus','saveBusConfig','addPlaceRow','savePlaceConfig',
  // Setup tab native port (tab builder)
  'loadAdminSetupView','loadAdminAddCustomFormView','_toggleFieldChip','updateIncludeCount','updateEditableCount',
  'loadMyTabDataView','loadStudentPortalForumView',
  'loadDiaryView','_diarySelectType','_diaryAudienceSetMode','_diaryAudienceSearchStudents','_diaryAudienceToggleStudent','_diarySubmit','_diarySetScope','_diaryDeleteEntry','_diaryOnClassChange',
  '_diaryOnDueModeChange','_diaryUpdateDueDateFromWeekday',
  'downloadImportDemoTemplate', 'pullStaffShortNames',
  'onDownloadCategoryChange','openColleagueProfile','closeColleagueProfileModal','saveProfileFieldVisibility',
  'saveColleagueCareerFields','toggleCareerHistory',
  'saveEditableProfileFields','togglePermanentTab','toggleLoginPasswordColumn','saveHouseColorsAdmin',
  'saveNewTab','addTabRow','addConditionRow','duplicateField','cutField',
  'copyField','pasteField','promoteTab','unpromoteTab','editTab',
  'deleteTabConfig','toggleStatus','adminResetPin',
  // Group Forms (team sign-up, e.g. Science Fair) — admin CRUD, native port
  // matching ccpc-students' own version. loadAdminGroupFormsView is also
  // reached via the dynamic nav `fn` dispatch (see loadAdminAddCustomFormView
  // above), so it needs the same protection.
  'loadAdminGroupFormsView','toggleGroupFormFlag','gfOnClassModeChange','gfOnGroupFieldChange','gfAddBand',
  'cancelGroupFormEdit','editGroupForm','saveGroupForm','deleteGroupFormConfig','gfShowCreateForm',
  'gfOpenRulesModal','_gfSaveRulesModal','gfOpenAdminCreateTeamModal','_gfSubmitAdminCreateTeam',
  'openGroupRoster','closeGroupRoster','setTeamLockAdmin','disbandTeamAdmin','deleteTeamAdmin','deleteAllDisbandedTeams',
  'exportGroupFormRoster','printGroupFormRoster',
  '_gfToggleRosterFilterPanel','toggleGfRosterFilter','clearGfRosterFilters',
  '_gfToggleRosterSortPanel','_gfRosterSortAdd','_gfRosterSortRemove','_gfRosterSortMove','_gfRosterSortSetField','_gfRosterSortSetDir',
  '_gfToggleReviewFilterPanel','toggleGfReviewFilter','clearGfReviewFilters',
  '_gfToggleReviewSortPanel','_gfReviewSortAdd','_gfReviewSortRemove','_gfReviewSortMove','_gfReviewSortSetField','_gfReviewSortSetDir',
  'printGroupFormProjectList','printGroupFormTokenList','printGroupFormTableStickers','printGroupFormJudgesSheet',
  '_printGfReviewProjectList','_printGfReviewTokenList','_printGfReviewTableStickers','_printGfReviewJudgesSheet',
  // Judges Sheet config modal — _gfJudgesSheetConfigByForm is referenced
  // directly (not just called) from inline onchange attributes, so it needs
  // reserving the same as a function name or renaming would break those.
  '_gfJudgesSheetConfigByForm','_gfJudgesSheetToggleCol','_gfJudgesSheetAddBlankCol','_gfJudgesSheetRemoveBlankCol','_gfPrintJudgesSheetNow',
  '_gfJudgesSheetAddCustomCol','_gfJudgesSheetRemoveCustomCol',
  // Reviewer routing rules editor (admin, attached to the roster screen) and
  // the reviewer-facing Review Submissions view — all reached via inline
  // onclick/onchange in generated markup, plus loadGroupFormReviewView via
  // the dynamic nav `fn` dispatch (same reason loadAdminGroupFormsView is
  // reserved above).
  'toggleGroupFormReviewerPanel','gfAddReviewerRule','saveGroupFormReviewerRules',
  '_gfOnRuleDimensionChange','_gfOnRuleModeChange',
  'loadGroupFormReviewView','_loadGfReviewTab','_exportGfReviewRoster','_printGfReviewRoster',
  'gfShowLinkQr','_gfDownloadLinkQr','tabShowLinkQr','_gfCopyLinkQrUrl',
  'requestTeamChangesAdmin','requestTeamChangesReviewer','editTeamDataAdmin','editTeamDataReviewer','_gfToggleEditHistory',
  'gfOnRefNumberToggle','_gfOnRefNumberSourceChange','gfAddRefNumberPart',
  'setReviewStatusAdmin','setReviewStatusReviewer','gfShowStudentInfo',
  // Judging rubric builder (Group Form editor) — "+ Add Criterion" button
  // and each row's own remove button are inline onclick in generated markup.
  'gfAddCriterionRow','_gfOnCriterionMaxChange','_gfOnBlankColMaxChange',
  // Judges (digital scoring) manager panel — toolbar button plus every
  // row's inline onclick/onchange in generated markup.
  'toggleGroupFormJudgesPanel','gfCreateJudge','gfRenameJudge','gfToggleJudgeEnabled',
  'gfShowJudgeLinkQr','gfRegenerateJudgeCode','gfDeleteJudge','gfCopyAllJudgeLinks',
  'gfOpenEditJudgeScoresModal','_gfSaveOneJudgeScoreRow',
  'toggleGroupFormRubricsPanel','gfAddRubricSet','gfRemoveRubricSet','gfAddRubricCriterion',
  '_gfToggleRubricJudge','_gfToggleRubricFilterDimValue','_gfOnRubricAssignTypeChange','gfSaveRubricSets',
  // Judges' default sort panel (roster toolbar) — admin-set default team
  // order for every judge's own scoring page, optionally locked there.
  'toggleGroupFormJudgesSortPanel','_gfJudgesSortAdd','_gfJudgesSortRemove','_gfJudgesSortMove',
  '_gfJudgesSortSetField','_gfJudgesSortSetDir','_gfSaveJudgesSort',
  // _gfJudgesSortLocked is assigned directly (not called) from the Lock
  // checkbox's inline onchange, same reason as _gfJudgesSheetConfigByForm above.
  '_gfJudgesSortLocked',
  // Judge Link Columns panel (roster toolbar) — which non-score info shows
  // on every judge's own scoring page.
  'toggleGroupFormJudgeColumnsPanel','_gfToggleJudgeLinkField','_gfSaveJudgeLinkFields',
  '_gfOnJudgeScopeDimensionChange','_gfSaveJudgeScope','_gfToggleJudgeScopeValue',
  '_gfToggleJudgesFilterValue','_gfSaveJudgesLayoutNow',
  // Judges Sheet's new "Judge" live-fill dropdown, plus the whole separate
  // Judges' Combined Result sheet (its own modal/column-picker/judge-picker,
  // mirroring the Judges Sheet's own _gfJudgesSheet* set above) — all
  // reached via inline onclick/onchange in generated markup.
  '_gfRenderJudgesSheetJudgeSelect',
  'printGroupFormJudgesCombined','_printGfReviewJudgesCombined',
  '_gfOpenJudgesCombinedModal','_gfJudgesCombinedToggleCol','_gfJudgesCombinedToggleJudge','_gfPrintJudgesCombinedNow',
  '_gfDownloadJudgesCombinedCsvNow',
  // Position Holders (top N per House/Group/Category combination, ranked
  // by judges' average) — its own modal/field-picker/judge-picker/print/
  // CSV, all reached via inline onclick/onchange in generated markup.
  // _gfPositionHoldersConfigByForm is also assigned to DIRECTLY (not just
  // called) from the Top-N number input and Title text input.
  'printGroupFormPositionHolders','_printGfReviewPositionHolders',
  '_gfTogglePositionHoldersField','_gfPositionHoldersToggleJudge',
  '_gfPrintPositionHoldersNow','_gfDownloadPositionHoldersCsvNow',
  '_gfPositionHoldersConfigByForm',
  '_gfTogglePositionHoldersCol','_gfPositionHoldersAddCustomCol','_gfPositionHoldersRemoveCustomCol',
  '_gfPositionHoldersInsertToken',
  // Icon picker (Tab builder + Group Form builder) — called via inline
  // onclick="_pickIcon(this)" in generated grid buttons.
  '_pickIcon',
  // Show-if condition builder's "+ Add condition" button — called via inline
  // onclick="_addShowIfCondRow(this...)" in showIfBlockHtml's generated markup.
  '_addShowIfCondRow',
  // Group Form cover photo widget — called via inline onchange/onclick in
  // loadAdminGroupFormsView's generated markup.
  '_gfHandleCoverSelect','_gfRemoveCoverPhoto',
  // Show-if condition builder's dependable-value mechanism — called via
  // inline onchange="_syncShowIfValueControl(this)" on each condition row's
  // Field select in showIfBlockHtml's/_showIfCondRowHtml's generated markup.
  '_syncShowIfValueControl',

  // Data tab native port (Phase 6, part 1)
  'loadAdminDataView','loadSummaryData','filterSummaryTable','exportSummaryData',
  'openTabAccessModal','filterTabAccessList','saveTabAccess',
  'openClassAccessModal','selectClassAccessUser','filterClassAccessStaff',
  'openTabCategoryLinkModal','saveTabCategoryLink',
  'toggleAllClassSections','saveClassAccess','removeClassAccess',
  'openSummaryMergeModal','createSummaryColumnMerge','removeSummaryColumnMerge',
  'openSummaryPrintModal','printSummaryData',

  // History/Photo/Notices/Import native ports (Phase 6, part 2)
  'loadAdminHistoryView','debounceLoadEditHistory','loadEditHistory','_historyPrevPage','_historyNextPage',
  '_historyShowTab','debounceLoadTeacherVisits','debounceLoadStudentVisits','_historyTeacherGoto','_historyStudentGoto',
  'loadAdminPhotoView','loadStudentForPhoto','handleStudentPhotoSelect','_photoBulkUpload',
  'loadAdminNoticesView','addNoticeRow','previewNotice','saveNoticeRow',
  'deleteNoticeRow','moveNotice',
  'loadAdminImportView','updateImportSample','previewBulkImport','confirmBulkImport',

  // Viewer Panel + Bus Tracker native ports (Phase 7)
  '_studentPortalNavClick','loadViewerPanelView','viewerSearch','toggleAllViewerRows',
  'viewerOpenBulkEditModal','viewerSubmitBulkEdit','viewerDownload','loadAdminBusTrackerView',

  // Full-field identifier-safe edit/add panels for students & staff
  'openStudentFormModal','submitStudentForm','openStaffFormModal','submitStaffForm','_sfOnDesignationChange',


  // Viewer Panel class-scoped custom-tab data browsing
  'loadClassTabData','saveClassTabData',

  // Admission Admin (native port of ccpc-admission) — app.html's sidebar
  // onclick + every onclick/onchange string built inside loadAdmissionAdminView()
  'loadAdmissionAdminView','_admShowView','_admShowTopTab','_admShowSection','_admFilterApps','_admFilterAppsDebounced',
  '_admLoadNewApplication','_admLoadForm','_admEditApp','_admEnterEditMode','_admRefreshApps','_admDeleteApp','_admChangeStatus',
  '_admToggleRowSelect','_admToggleSelectAll','_admClearBulkSelection','_admApplyBulkStatus','_admBulkDeleteSelected','_admTableGoPage',
  '_admToggleFilterPanel','toggleAdmFilter','_admFilterSecToggle','_admClearFilterKey','clearAdmFilters','_admClearStatusFilter','_admSetScanDateFilter','_admApplyFilters','_admCreateCustomCountFromFilters',
  '_ccpcCsvPickerCancel','_ccpcCsvPickerConfirm','_ccpcCsvPickerToggle','_ccpcCsvPickerSelectAll','_ccpcCsvPickerSelectNone','_ccpcCsvPickerSetFilter',
  '_admExportCsvConfigureColumns','_admCandExportCsvConfigureColumns',
  '_admOpenFieldCombinesModal','_admFieldCombineHeaderChange','_admFieldCombineAdd','_admFieldCombineRemove',
  'loadDbBackupView','_dbBackupTriggerNow','_dbBackupSaveSchedule','_dbBackupOpenSetPasskey','_dbBackupRestore','_dbBackupDelete',
  '_admCustomCounterPopulateValueSelect','_admCustomCounterAddCondition','_admCustomCounterRemoveCondition','_admCustomCounterToggleGroupBy',
  '_admCustomCounterClearDraft','_admCustomCounterSaveAsCard','_admCustomCounterDeleteCard',
  '_admCustomCounterStartArrange','_admCustomCounterCancelArrange','_admCustomCounterSaveArrange',
  '_admSubmissionSummaryOptionChange','_admPrintSubmissionSummary',
  '_admSubmissionSummaryToggleClass','_admSubmissionSummaryToggleColumn','_admSubmissionSummaryAddCombine','_admSubmissionSummaryRemoveCombine',
  '_admAppColumnsToggleEditor','_admAppColumnsSetLabel','_admAppColumnsAddColumn','_admAppColumnsRemoveColumn',
  '_admAppColumnsAddField','_admAppColumnsRemoveField','_admAppColumnsReset','_admAppColumnsCancel','_admAppColumnsSave',
  '_admDupesToggle','_admDupesToggleField','_admDupesFind','_admDupesClose','_admDupesToggleRow','_admDupesDeleteSelected',
  '_admAddAcademicRow','_admAddSiblingRow','_admSaveApplication','_admHandlePhoto',

  // Admission Admin Phase 2 (Settings: Index Pattern/Form Fields/Circular/
  // Payments & Admit/Counters) — every onclick/onchange string built inside
  // _admRenderSettingsSections() and the row-builder functions it calls.
  '_admExportCsv','_admPrintFilteredApps','_admOpenSettings','_admShowSettingsTab','_admInsertToken',
  '_admIndexAddCode','_admIndexDelCode','_admUpdateIndexPreview','_admSaveIndexSettings',
  '_admFFAdd','_admFFSave','_admFFUpdateProp','_admFFChangeSection','_admFFMove','_admFFDelete',
  '_admFFAddSection','_admFFRenameSection','_admFFToggleSection','_admFFDeleteSection',
  '_admSaveCircular','_admLoadIndexAndCircular','_admCircAddClass','_admCircRemoveClass',
  '_admCircToggleVersion','_admCircToggleCategory','_admCircSetSeats','_admCircSetFee',
  '_admSavePaymentSettings','_admLoadPaymentsList','_admVerifyPay','_admMarkPaidByKey',
  '_admAdmitFileChosen','_admAdmitPasteChanged','_admIssueAdmitsGo',
  '_admLoadCounters','_admResetCounter',

  // Admission Admin Phase 3 (SMS/OTP settings + Scan) — onclick strings in
  // _admRenderSettingsSections()'s adm-set-sms/adm-set-scan panels and in
  // _admRenderScanResult()'s dynamically-built status-select onclick.
  '_admSaveSmsSettings','_admSendTestSms','_admStartScan','_admStopScan','_admConfirmScanStatus','_admRenderScanLog','_admCandToggleScanList','_lpBulkCopyMessage','_lpCopyNotebookMessage',

  // Admission Admin Phase 4 (Form Designer canvas + Admit Card Designer +
  // native print) — two groups:
  // (a) onclick strings built inside _admRenderSettingsSections()'s new
  //     adm-set-form/adm-set-admit panels, _admRenderFormTplBar() and
  //     _admRenderAdmitTplBar(), plus the new Print/Admit Card buttons in
  //     the application editor header and dashboard row actions.
  // (b) bare identifiers this file's own code reads/writes by NAME that are
  //     declared in the two lazy-loaded, NEVER-obfuscated static files
  //     public/admission-print-templates.js and public/admission-form-
  //     designer.js (loaded as plain <script> tags, same multi-file-globals
  //     setup as the reference ccpc-admission app) — without this, the
  //     obfuscator would rename this file's references to e.g. "formLayout"
  //     while the external file's own "formLayout" declaration stays
  //     unrenamed, breaking the cross-file link in both directions
  //     (including "currentFormSettings", declared IN this file but read
  //     by bare name from admission-form-designer.js as a global fallback).
  '_admFormSaveTpl','_admFormSwitchTpl','_admFormSaveAsTpl','_admFormRenameTpl',
  '_admFormDeleteTpl','_admFormNewTpl','_admSaveAdmitDesign','_admResetAdmitDesign',
  '_admUpdateAdmitPreview','_admSwitchAdmitTpl','_admAdmitSaveTpl','_admAdmitSaveAsTpl',
  '_admAdmitRenameTpl','_admAdmitDeleteTpl','_admAdmitNewTpl',
  '_admFormExportTpl','_admFormImportFile','_admAdmitExportTpl','_admAdmitImportFile',
  '_admPrintAdmitCard','_admPrintForm','_admPrintFormById','_admPrintAdmitById',
  'fdAddEl','fdZoom','fdZoomFit','fdClearCanvas','fdLoadOfficialTemplate','previewFormLayout','fdSelect','initCanvas',
  'formLayout','currentFormSettings','deepMerge','generateAdmitHtml','generateFormHtml',
  'generateFormFromLayout','DEFAULT_FORM','DEFAULT_ADMIT','DEMO_APP','openPrintTab',

  // External-Candidate Exam Management (Part 2 of the Admission Admin plan)
  // — a second, separate entity from admission_applications above: never
  // created in this system, only imported via Excel from an outside
  // admission system, then room/seat-allocated, printed, and scanned. Every
  // onclick/onchange string built inside _admCandRenderSections() and the
  // toolbar button added to loadAdmissionAdminView()'s dashboard header.
  '_admOpenCandidates','_admCandShowTab','_admCandShowSetupSubTab','_admCandEnterCircular','_admCandSwitchCircular',
  '_admCandEditCircular','_admCandCancelEditCircular','_admCandSaveCircularForm',
  '_admCandEnterSession','_admCandCreateSession','_admCandSwitchSession',
  '_admCandHandleImportFile','_admCandUpdateMappingSample',
  '_admCandApplySavedTemplate','_admCandSaveMappingTemplate','_admCandPreviewImport','_admCandConfirmImport',
  '_admCandDeleteSelectedTemplate',
  '_admCandSetRowFieldKey','_admCandSetPrimaryKey','_admCandAddSelectedFields','_admCandAddAllRemainingFields','_admCandRemoveRow',
  '_admCandLoadList','_admCandFilterList','_admCandFilterListDebounced','_admCandExportCsv','_admCandDeleteCandidate',
  '_admCandToggleRowSelect','_admCandToggleSelectAll','_admCandClearSelection','_admCandDeleteSelected',
  '_admCandPrintFormTemplate','_admCandPrintAdmitTemplate',
  '_admCandRoomHandleImportFile','_admCandRoomConfirmImport','_admCandRoomFormOpen','_admCandRoomFormSave','_admCandRoomDelete','_admCandRoomBuildingSelectChange','_admCandRoomPickExisting','_admCandRoomNameInput','_admCandRoomSetCapQuick','_admCandRoomCancelEdit','_admCandRoomFilterChange','_admCandRoomInlineCapSave','_admCandRoomOpenLayout','_admCandRoomToggleSelect','_admCandRoomToggleSelectAll','_admCandRoomClearSelection','_admCandRoomsBulkSetCap','_admCandRoomsBulkSetBuilding','_admCandRoomsBulkApplyLayout','_admCandRoomsBulkDelete','_admCandRoomDynToggle','_admCandRoomDynClear','_admCandRoomToggleFilterPanel','_exSeatRoomPickExisting','_exSeatRoomNameInput','_exSeatRoomCancelEdit','_exSeatRoomInlineCapSave','_exSeatRenderRoomsTable','_exSeatRoomToggleSelect','_exSeatRoomToggleSelectAll','_exSeatRoomClearSelection','_exSeatRoomDynToggle','_exSeatRoomDynClear','_exSeatRoomToggleFilterPanel','_exSeatRoomsBulkSetCap','_exSeatRoomsBulkSetBuilding','_exSeatRoomsBulkApplyLayout','_exSeatRoomsBulkDelete','_exSeatRoomsUseForAlloc','_exSeatAllocSelectionChanged','_exSeatAllocSelectAll',
  '_admCandRunAllocation','_admCandClearAllocation','_admCandRenderAllocRoomPicker','_admCandUpdateAllocPreview',
  '_admCandAutoAllocFormOpen','_admCandAutoAllocFormClose','_admCandAutoAllocFieldChange','_admCandAutoAllocSave','_admCandAutoAllocEdit','_admCandAutoAllocToggle','_admCandAutoAllocDelete',
  '_admSpInit','_admSpSelectSchedule','_admSpNewSchedule','_admSpDuplicateSchedule','_admSpDeleteSchedule','_admSpSetSubView','_admSpUpdateSchedProp','_admSpToggleExcludeStatus','_admSpToggleCriteria','_admSpToggleFilterPanel','_admSpToggleDynFilter','_admSpClearDynFilters','_admSpToggleFilterLock','_admSpSelectCriteria','_admSpAddRowForCriteria','_admSpAutoFillCriteria','_admSpSplitEvenlyCriteria','_admSpAutoFillAllIncluded','_admSpImportFromCurrentDb','_admSpClearPlanRows','_admSpRowChangeCrit','_admSpRowChangeRoom','_admSpRowInputSeats','_admSpRowApplySuggested','_admSpRowDelete','_admSpRowMove','_admSpRowDragStart','_admSpRowDragOver','_admSpRowDragLeave','_admSpRowDrop','_admSpRowDragEnd','_admSpRoomPoolSetFilter','_admSpRoomPoolClick','_admSpPoolToggleSelect','_admSpPoolSelectAllFiltered','_admSpPoolClearSelection','_admSpPoolToggleFilterPanel','_admSpPoolDynToggle','_admSpPoolDynClear','_admSpPoolBulkAllocate','_admSpPoolBulkSplitEvenly','_admSpPoolBulkSetCap','_admSpPoolBulkApplyLayout','_admSpSaveDraft','_admSpSaveAndApply','_admSpClearScheduleDbSeats','_admSpOpenTopPageModal','_admSpOpenSeatTokenModal','_admSpOpenSigColsModal','_admSpSigColAdd','_admSpSigColMove','_admSpSigColRemove','_admSpSigColUpdate','_admSpSigInfoPartToggle','_admSpSigColsReset','_admSpSigColsSave','_admSpLayOpenRoom','_admSpLayToggleShowAllRooms','_admSpLaySetMode','_admSpLaySetOnePage','_admSpLaySetPane','_admSpLayToggleSec','_admSpLayPrintOnePage','_admSpLaySetFillOrder','_admSpLaySetMixMode','_admSpLayApplyMixToAll','_admSpLaySetColMixGroup','_admSpLayResetSwaps','_admSpLayAddColumn','_admSpLayRemoveColumn','_admSpLayUpdateColumn','_admSpLayApplyPreset','_admSpLayAutoFitCapacity','_admSpLayAddFixture','_admSpLayUpdateFixture','_admSpLayRemoveFixture','_admSpLaySeatClick','_admSpLaySetDisplayField','_admSpLayToggleShowName','_admSpLayToggleShowClass','_admSpLaySetPrintOrient','_admSpLaySetPrintPaper','_admSpLaySetPrintFit','_admSpLayCopyFromRoom','_admSpLayApplyToSameCap','_admSpLaySaveLayouts','_admSpLayPrintRoomMap','_admSpOpenSeatInfoModal','_admSpSeatInfoToggle','_admSpSeatInfoSetField','_admSpSeatInfoAddLine','_admSpSeatInfoUpdateLine','_admSpSeatInfoMoveLine','_admSpSeatInfoRemoveLine','_admSpSeatInfoReset','_admSpSeatInfoSave','_admSpCmSelectItem','_admSpCmSetTool','_admSpCmTogglePreview3D','_admSpCmPreviewPreset','_admSpCmStartDrag','_admSpCmStartResize','_admSpCmCanvasClick','_admSpCmAddBuilding','_admSpCmAddLandmark','_admSpCmAddRoad','_admSpCmDeleteSelected','_admSpCmUpdateSelected','_admSpCmUpdateGate','_admSpCmRouteUndo','_admSpCmRouteClear','_admSpCmRouteAuto','_admSpCmRoadUndo','_admSpCmRoadClear','_admSpCmFetchSatellite','_admSpCmSetGroundTransform','_admSpCmToggleTraceMode','_admSpCmUploadBldgPhoto','_admSpCmClearBldgPhoto','_admSpCmOpenBldg3DPreview','_admSpCmUploadGround','_admSpCmSetGroundOpacity','_admSpCmClearGround','_admSpCmResetDefault','_admSpCmSave','_admSpRlSelectItem','_admSpRlAdd','_admSpRlAutoArrange','_admSpRlDeleteSelected','_admSpRlUpdateSelected','_admSpRlToggleRoom','_admSpRlStartDrag','_admSpRlStartResize','_admSpRlSave','_admSpRlTogglePublish','_admSpRlPrintPoster','_exSeatOpenGlobalLayoutDesigner','_exSeatCloseGlobalLayoutModal','_exSeatPrintVisualRoomLayout','_admSpPrintAtAGlance','_admSpPrintAllRoomsSummary','_admSpExportExcel','_admSpPrintNoticeBoard','_admSpPrintPacketInfo','_admSpPrintRoomSeatGrid','_admSpPrintSignatureSheet','_admSpPrintBoothDirectory','_admSpSmsSaveConfig','_admSpSmsInsertToken','_admSpSmsTemplateInput','_admSpSmsSetFilter','_admSpSmsRoomFilterChange','_admSpSmsSearchInput','_admSpSmsSendBatch','_admSpSmsStopSending','_admSpSmsExportCsv',
  '_admCandTplBulkApply','_admCandSaveTemplateMap',
  '_admCandPrintSignatureSheet','_admCandPrintTokenList','_admCandBulkUpload',
  '_admCandScanShowMode','_admCandScanSetScope','_admCandScanChangeScope','_admCandScanStart','_admCandScanStop','_admCandScanManualLookup','_admCandScanChooseInput',
  '_admCandCopyApplyLink',
  '_admCandTagDefTypeChange','_admCandTagDefSave','_admCandTagDefDelete','_admCandScanTagDefChange','_admCandScanLockTag',
  '_admCandMarksFieldSave','_admCandMarksFieldDelete','_admCandSubmitMarksForm','_admCandCancelMarksForm',
  '_admCandScanToggleOptionCreate','_admCandScanOptionBehaviorChange','_admCandScanOptionTagTypeChange',
  '_admCandScanOptionCreate','_admCandScanOptionDelete','_admCandScanOptionEditOpen','_admCandScanOptionEditTagTypeChange','_admCandScanOptionEditSave','_admCandFormFieldAdd','_admCandFormFieldRemove','_admCandFormFieldTypeChanged','_admCandFixedSet','_scanCamRetry','_admFormFilterTyped','_admCandOptLock','_admCandFixedClear','_admCandSaveQrValuePattern','_admCandBlindSave','_admCandBarcodeStart',
  // Export Templates (shared by Applications + Candidates) -- Part "server-saved templates with column merging + print"
  '_admOpenExportTemplates','_admCandOpenExportTemplates','_admToggleHideFilteredCol','_ccpcTplBuilderOpen','_ccpcTplEditSelected','_ccpcTplDownloadExcel','_ccpcTplPrintNow','_ccpcTplDelete','_ccpcTplFieldToggle','_ccpcTplMergeAdd','_ccpcTplMergeRemove','_ccpcTplSave','_ccpcTplMergePickToggle','_ccpcTplMergeDelimPresetChange','_ccpcTplFilterChecklist','_ccpcTplHideFilteredToggle','_ccpcTplHeaderLineAdd','_ccpcTplHeaderLineRemove','_ccpcTplEntryMove','_ccpcTplEntryRemove',
  '_admOpenCustomColsModal','_admCustomColRenderModal','_admCustomColEdit','_admCustomColDelete','_admCustomColSliceModeChange','_admCustomColAddPart','_admCustomColRemovePart','_admCustomColSetSep','_admCustomColDragStart','_admCustomColDragOver','_admCustomColDragLeave','_admCustomColDrop','_admCustomColDragEnd','_admCustomColCondDraft','_admCustomColCondModeChange','_admCustomColCondRuleAdd','_admCustomColCondRuleRemove','_admCustomColCondRuleSet','_admCustomColAddCond','_admCustomColEditCondPart','_admCustomColCancelCondEdit','_admCustomColSave',
  '_admOpenTokenDesignerModal','_admTokenPaperChanged','_admTokenEditSelected','_admTokenDuplicateSelected','_admTokenDeleteSelected','_admTokenBuilderOpen','_admTokenRenderSelectModal','_admTokenCanvasProp','_admTokenStartDrag','_admTokenUpdateEl','_admTokenDeleteEl','_admTokenAddField','_admTokenMergePickToggle','_admTokenAddMerge','_admTokenAddText','_admTokenInsertQrToken','_admTokenAddQr','_admTokenInsertBcToken','_admTokenAddBarcode','_admTokenSelectEl','_admTokenMoveLayer','_admTokenLayerDragStart','_admTokenLayerDragOver','_admTokenLayerDragLeave','_admTokenLayerDrop','_admTokenLayerDragEnd','_admTokenSave','_admTokenPrintAll','_admTokenSetZoom','_admTokenColDragStart','_admTokenCanvasDrop','_admTokenFilterDragCols','_admTokenQuickAddCol','_admTokenAddPhotoField','_admTokenAddLogo','_admTokenUploadImage',
  '_admOpenTopPageModal','_admTopRenderSelectModal','_admTopRoomChange','_admTopToggleCoverOpts','_admTopUpdatePrintBtn','_admTopOpenCoverDesigner','_admTopCoverEditSelected','_admTopCoverDeleteSelected','_admTopBuilderBack','_admTopSetListDelim','_admTopSetIdRangeDelim','_admTopToggleIdField','_admTopClearElDelim','_admTopEditSelected','_admTopDuplicateSelected','_admTopDeleteSelected','_admTopBuilderOpen','_admTopPaperChange','_admTopPageProp','_admTopSetPageRadius','_admTopSetShapeRadius','_admTopSliceModeChange','_admTopFilterDragCols','_admTopQuickAddCol','_admTopColDragStart','_admTopCanvasDrop','_admTopAddField','_admTopAddColHeader','_admTopAddSlice','_admTopAddText','_admTopAddTable','_admTopAddShape','_admTopAddPhotoField','_admTopAddLogo','_admTopUploadImage','_admTopInsertQrToken','_admTopAddQr','_admTopInsertBcToken','_admTopAddBarcode','_admTopSetZoom','_admTopStartDrag','_admTopStartResize','_admTopStepFont','_admTopSetCurve','_admTopSelectEl','_admTopMoveLayer','_admTopLayerDragStart','_admTopLayerDragOver','_admTopLayerDragLeave','_admTopLayerDrop','_admTopLayerDragEnd','_admTopResizeTable','_admTopSetTableCell','_admTopSelectTableCell','_admTopUpdateTableCellStyle','_admTopInsertIntoTableCell','_admTopSetColWidthMode','_admTopSetColWidthVal','_admTopUpdateEl','_admTopDeleteEl','_admTopSave','_admTopPrintAll','_admTopMergeSliceModeChange','_admTopMergeAddPart','_admTopMergeRemovePart','_admTopMergeRenderStaging','_admTopAddMerged','_admTopElMergeRemovePart','_admTopElMergeAddPart',
  '_admCandRenderScanDataTable','_admCandScanDataToggleColsPanel','_admCandScanDataToggleCol','_admCandScanDataFieldFilterRender','_admCandScanDataMoveCol',
  '_admCandScanDataFilterChanged','_admCandScanDataGoPage','_admCandScanDataExportCsv','_admCandScanDataPrint',
  '_admCandTagFilterDefChange','_admCandShowTagHistory',
  '_admCandCommitteeAdd','_admCandCommitteeSave','_admCandCommitteeRemove','_admCandPullCommitteeMembers',
  '_admCandPickExistingSession','_admCandEditSession','_admCandDeleteSession',
  '_admCandFilterCircularList','_admCandShowCircularForm',
  '_admCandSaveVortibdCreds','_admCandLoadVortibdCirculars','_admCandSaveVortibdSyncConfig','_admCandSaveVortibdCircularLink',
  '_admCandPullVortibdFile','_admCandSyncVortibdNow',
  '_admCandAddVortibdScheduleRow','_admCandRemoveVortibdScheduleRow','_admCandUpdateVortibdScheduleRow',
  // Diary "Cases" (committees, triage, referral, QR scan panel) -- Part 18
  '_diarySelectCaseType','_diaryCommitteeFormOpen','_admCommManage','_admCommPanelClose','_admSpLayResetToShared','_admSpPickInput','_admSpPickOpenSet','_admSpPickToggle','_admSpPickSelectMatches','_admSpToggleGroupsPanel','_admSpAddCatGroup','_admSpRenameCatGroup','_admSpToggleGroupCat','_admSpRemoveCatGroup','_admSpLayMakeShared','_admSpLaySetPlanSeats','_diaryCommitteeDelete','_diaryCommitteeOpenMembers',
  '_diaryCommitteeOpenSubtypes','_diaryCommitteeOpenQueue','_diaryCommitteeOpenRules','_diaryRenderCommitteesOverview',
  '_diaryCommitteeFormSave','_diaryCommitteeMemberAdd','_diaryCommitteeMemberToggleChairman','_diaryCommitteeMemberToggleSorter','_diaryCaseCommitteeChanged','_diaryCaseTriageQuick','_diaryCommitteeMemberRemove',
  '_diarySubtypeSave','_diarySubtypeDelete','_diaryCaseTriageOpen','_diaryRuleFormOpen','_diaryRuleDuplicate',
  '_diaryRuleDelete','_diaryRuleScopeSetMode','_diaryRuleScopeUpdate','_diaryRuleSave','_diaryCaseOpenDetail',
  '_diaryEntryEditOpen','_diaryEntryEditSave','_diaryCloseSimpleModal','_diaryCaseReferOpen','_diaryCaseClose',
  '_diaryCaseTriageSubtypeChange','_diaryCaseTriageSave','_diaryCaseReferSave','_diaryRepliesToggle','_diaryReplySend',
  '_diaryQrManualSubmit','_diaryQrCloseScanner','_diaryCasePanelShowTab',
  // First-time walkthrough tour (onclick-bound Next/Skip buttons built dynamically)
  '_tourNext','_tourSkip',
  // Clubs (admin club CRUD, class-teacher assignment, club-teacher roster) -- Part 19
  'loadClubsView','_myClassAssignClub','_clubsShowTab','_clubsSelectClub','_clubsApplyFilter',
  '_clubsManageAddClub','_clubsManageRenameClub','_clubsManageDeleteClub','_clubsManageRemoveTeacher','_clubsTeacherSearch',
  '_clubsManageAddBranch','_clubsManageDeleteBranch','_clubsToggleSelfAssignLock','_clubsManageUpdateField',
  '_clubsNoticesSelectClub','_clubsNoticesSelectBranch','_clubsPostNotice','_clubsDeleteNotice','_diaryCommitteeOpenActivityLog',
  '_diaryCaseOpenStudentPanel',
  // Calendar + Dashboard -- Part 20
  'loadMainDashboard','loadCalendarView','_calShowTab','_calMonthPrev','_calMonthNext',
  '_calOpenDayDetail','_calOpenEventDetail','_setUpcomingView','_calEventDelete','_calEventFormSave',
  '_calEvtHandleImportFile','_calOpenExport','loadExamCommitteeView','loadLiveClassesView','loadLiveReportView','loadRoutineEditorView','_reSetSection','_reAddClass','_reDiscard','_reSave','_reClearRow','_reUndoClick','_reClearFilters','_reExportCsv','_cordRoleSync','_exSeatSubTab','_exSeatSyncExam','_exSpCreateExam','_exSpUseExam', '_setRoutineSeason', '_calMonthToday','_ecShowTab','_ecSetSection','_ecTemplate','_ecReadFile','_ecPublish','_ecRemove','_ecStaffSearchInput','_ecAddMember','_ecPullCommittees','_ecRemoveMember','_openPostponeDialog','_dailySetupCheck','_dailySetupPick','_openAbsenceDialog','_calMgFilter','_calMgEdit','_calMgSave','_calMgDelete','_calExportFill','_calDoExport','_calEvtConfirmImport','_calSyncGoogleHolidays',
  // ID Card Process (QR-scan a card -> show student -> bind a fresh NFC tag,
  // then reopen the scanner; Manage Access tab adds staff individually or
  // bulk-pulled from existing HR committees)
  'loadIdCardProcessView','_idCardShowTab','_idCardQrScanStart','_idCardCancelScan',
  '_idCardSkipCard','_idCardPick','_idCardNfcScanStart','_idCardNfcCancel','_idCardManualPrompt',
  '_idCardCancelManualEntry','_idCardManualSubmit','_idCardStaffSearchInput',
  '_idCardAddIndividual','_idCardPullCommittees','_idCardRemoveAdmin',
  // Question Bank & Quizzes: the sidebar link, and what public/js/qz-*.js calls by name
  'loadQuestionBankView','loadQuizzesView','loadChallengesView','loadRewardsView','loadStudentReviewsView','loadFlashcardsView','loadXpBoardView','loadXpSettingsView','_studyBadge','showToast','showConfirm','ensureXLSX','_invPushNavLevel','_invNavStack'
];

// Strip HTML comments and collapse whitespace
function minifyHtml(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*/g, '\n')
    .replace(/>\s+</g, '><')
    .trim();
}

// Read all view HTML files from _src/views/ and build an inline map
function buildViewMap(srcDir) {
  const viewsDir = path.join(srcDir, 'views');
  if (!fs.existsSync(viewsDir)) return {};
  const map = {};
  for (const f of fs.readdirSync(viewsDir)) {
    if (f.endsWith('.html')) {
      map[f] = minifyHtml(fs.readFileSync(path.join(viewsDir, f), 'utf8'));
    }
  }
  return map;
}

// Prefix injected before app.js — intercepts fetch('/views/X') to return inline HTML
function buildViewShim(viewMap) {
  const json = JSON.stringify(viewMap);
  // Overrides window.fetch for /views/* paths; all other requests pass through
  return `(function(){var __V=${json};var _f=window.fetch.bind(window);window.fetch=function(u,o){var k=String(u).replace(/^\\/views\\//,'');if(__V[k])return Promise.resolve({ok:true,text:function(){return Promise.resolve(__V[k]);}});return _f(u,o);};})();`;
}

async function build() {
  const srcDir = path.join(__dirname, '../_src');
  const outDir = path.join(__dirname, '../public');

  // ── Step 1: obfuscate app.js (with inlined views) ──────────────────────────
  const appSrcPath = path.join(srcDir, 'app.js');
  if (fs.existsSync(appSrcPath)) {
    const viewMap  = buildViewMap(srcDir);
    const viewShim = buildViewShim(viewMap);
    const appCode  = fs.readFileSync(appSrcPath, 'utf8');

    // First pass: terser compress to strip console.log and dead code
    const terserResult = await minify(viewShim + '\n' + appCode, {
      compress: { drop_console: true, drop_debugger: true, passes: 2 },
      mangle: false,   // no mangle yet — obfuscator handles that
      format: { comments: false }
    });

    // Second pass: javascript-obfuscator for real obfuscation
    const obfResult = JavaScriptObfuscator.obfuscate(terserResult.code, {
      compact: true,
      controlFlowFlattening: false,   // keep off — doubles file size for little gain
      deadCodeInjection: false,
      debugProtection: false,
      disableConsoleOutput: false,    // already stripped by terser above
      identifierNamesGenerator: 'hexadecimal',
      renameGlobals: false,           // don't touch window/document/etc.
      rotateStringArray: true,
      selfDefending: false,
      shuffleStringArray: true,
      splitStrings: false,
      stringArray: true,
      stringArrayCallsTransform: true,
      stringArrayEncoding: ['base64'],
      stringArrayIndexShift: true,
      stringArrayRotate: true,
      stringArrayShuffle: true,
      stringArrayThreshold: 0.8,
      unicodeEscapeSequence: false,
      reservedNames: RESERVED         // preserve onclick handler names
    });

    const out = path.join(outDir, 'app.js');
    fs.writeFileSync(out, obfResult.getObfuscatedCode(), 'utf8');
    const inKb  = (appCode.length / 1024).toFixed(1);
    const outKb = (fs.statSync(out).size / 1024).toFixed(1);
    console.log(`✓ app.js: ${inKb}KB → ${outKb}KB  (${Object.keys(viewMap).length} views inlined)`);
  }

  // ── Step 2: obfuscate shim.js ───────────────────────────────────────────────
  const shimSrc = path.join(srcDir, 'shim.js');
  if (fs.existsSync(shimSrc)) {
    const code = fs.readFileSync(shimSrc, 'utf8');
    const r = await minify(code, {
      compress: { drop_console: true, drop_debugger: true, passes: 2 },
      mangle: { toplevel: true, reserved: RESERVED },
      format: { comments: false }
    });
    fs.writeFileSync(path.join(outDir, 'shim.js'), r.code, 'utf8');
    console.log(`✓ shim.js: ${(code.length/1024).toFixed(1)}KB → ${(r.code.length/1024).toFixed(1)}KB`);
  }

  // ── Step 3: minify app.html + inject cache-bust version ────────────────────
  const htmlSrc = path.join(outDir, 'app.html');
  if (fs.existsSync(htmlSrc)) {
    const raw = fs.readFileSync(htmlSrc, 'utf8');
    const ver = Date.now().toString(36);  // short base-36 timestamp
    const min = raw
      .replace(/<!--[\s\S]*?-->/g, '')        // remove HTML comments
      .replace(/[ \t]{2,}/g, ' ')             // collapse repeated spaces/tabs
      .replace(/\n\s*\n/g, '\n')              // collapse blank lines
      .replace(/>\s{2,}</g, '><')             // remove space between tags
      // inject version query string for cache-busting
      .replace(/src="\/app\.js(\?v=[^"]*)?"/g,   `src="/app.js?v=${ver}"`)
      .replace(/src="\/shim\.js(\?v=[^"]*)?"/g,  `src="/shim.js?v=${ver}"`)
      .replace(/src="\/js\/(xp-counter|xp-teacher|vps-status|view-as|menu-search|session|setup-hub|profile-mobile)\.js(\?v=[^"]*)?"/g, `src="/js/$1.js?v=${ver}"`)
      .replace(/href="\/styles\.css(\?v=[^"]*)?"/g, `href="/styles.css?v=${ver}"`)
      .trim();
    fs.writeFileSync(htmlSrc, min, 'utf8');
    console.log(`✓ app.html: ${(raw.length/1024).toFixed(1)}KB → ${(min.length/1024).toFixed(1)}KB  (v=${ver})`);
  }

  // ── Step 4: copy CSS ────────────────────────────────────────────────────────
  const css = path.join(srcDir, 'styles.css');
  if (fs.existsSync(css)) {
    fs.copyFileSync(css, path.join(outDir, 'styles.css'));
    console.log('✓ styles.css copied');
  }
}

build().catch(e => { console.error('Build failed:', e); process.exit(1); });
