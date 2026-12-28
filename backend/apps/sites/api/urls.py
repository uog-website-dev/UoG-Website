"""Site, domain and per-site module endpoints under /api/v1/sites/."""
from django.urls import path
from apps.cms.api.homepage_templates import HomepageTemplateCatalogue, HomepageTemplatePrepare, HomepageTemplateApply
from rest_framework.routers import SimpleRouter

from apps.cms.api.assistant import (
    SiteAssistantConversationDetail,
    SiteAssistantConversationList,
    SiteAssistantAnalytics,
    SiteAssistantAppearanceView,
    SiteAssistantChat,
    SiteAssistantFeedback,
    SiteKnowledgeArticleDetail,
    SiteKnowledgeArticles,
    SiteKnowledgeCategories,
)
from apps.cms.api.pages import SitePageViewSet
from apps.cms.api.documents import SiteDocuments, SiteDocumentCategories, SiteDocumentCategoryDetail, SiteDocumentDetail, SiteDocumentWorkflow, SiteDocumentFilePreview
from .course_catalog_resources import (
    CourseCatalogAvailableDocuments,
    CourseCatalogResourceDetail,
    CourseCatalogResourceReorder,
    CourseCatalogResources,
    PublicCourseCatalogResourceFile,
)
from apps.cms.api.events import SiteEvents, SiteEventDetail, SiteEventAction, SiteEventPreview, SiteEventStarters
from apps.cms.api.whoswho import (
    SiteWhoDocumentFile,
    SiteWhoProfileAction,
    SiteWhoProfileDetail,
    SiteWhoProfiles,
)
from apps.cms.api.staff_profiles import (
    SiteStaffProfiles,
    SiteStaffProfileDetail,
    SiteStaffProfileAction,
    SiteStaffProfilePreview,
)
from apps.cms.api.staff_affiliations import (
    SiteStaffAffiliations,
    SiteStaffAffiliationDetail,
)
from apps.cms.api.staff_credentials import (
    SiteStaffExperiences,
    SiteStaffExperienceDetail,
    SiteStaffExperiencesReorder,
    SiteStaffQualifications,
    SiteStaffQualificationDetail,
    SiteStaffQualificationsReorder,
)
from apps.cms.api.staff_research import (
    SiteStaffPublications,
    SiteStaffPublicationDetail,
    SiteStaffProfileKeywords,
    SiteStaffProfilePublications,
    SiteStaffProfilePublicationDetail,
    SiteStaffProfilePublicationsReorder,
)
from apps.cms.api.staff_leadership import (
    SiteStaffLeadership,
    SiteStaffLeadershipDetail,
)
from apps.cms.api.job_categories import (
    SiteVacancyCategories,
    SiteVacancyCategoryDetail,
    SiteVacancyCategorySeedDefaults,
)
from apps.cms.api.job_documents import (
    SiteVacancyAvailableDocuments,
    SiteVacancyDocumentDetail,
    SiteVacancyDocumentReorder,
    SiteVacancyDocuments,
)
from apps.cms.api.job_notices import (
    SiteVacancyNoticeDetail,
    SiteVacancyNoticeDocumentDetail,
    SiteVacancyNoticeDocuments,
    SiteVacancyNoticeHistory,
    SiteVacancyNoticePublish,
    SiteVacancyNoticeReorder,
    SiteVacancyNotices,
    SiteVacancyNoticeWithdraw,
)
from apps.cms.api.job_vacancies import (
    SiteVacancies,
    SiteVacancyAction,
    SiteVacancyDetail,
    SiteVacancyDuplicate,
    SiteVacancyExport,
    SiteVacancyHistory,
    SiteVacancyOrganizations,
    SiteVacancyOverview,
    SiteVacancyPreview,
)
from apps.cms.api.event_sessions import (
    SiteEventSessions,
    SiteEventSessionDetail,
    SiteEventSessionAction,
    SiteEventSessionsReorder,
)
from apps.cms.api.event_people import (
    SiteEventPeople,
    SiteEventPersonDetail,
    SiteEventSessionPeople,
    SiteEventSessionPersonDetail,
    SiteEventSessionPeopleReorder,
)
from apps.cms.api.event_managers import (
    SiteEventManagerDetail,
    SiteEventManagerDirectory,
    SiteEventManagers,
)
from apps.cms.api.event_attendance import (
    SiteEventAttendanceList,
    SiteEventSessionAttendance,
    SiteEventSessionAttendanceUndo,
    SiteEventCheckIn,
    SiteEventCheckInScan,
    SiteEventCheckOut,
    SiteEventReport,
    SiteEventReportExport,
)
from apps.cms.api.event_registrations import (
    SiteEventRegistrationBadge,
    SiteEventRegistrationDetail,
    SiteEventRegistrations,
    SiteEventRegistrationsExport,
)
from apps.cms.api.event_resources import (
    SiteEventResourceDetail,
    SiteEventResourceFile,
    SiteEventResourceVisibility,
    SiteEventResources,
    SiteEventResourcesReorder,
)
from apps.cms.api.event_gallery import (
    SiteEventGallery,
    SiteEventGalleryDetail,
    SiteEventGalleryPublish,
    SiteEventGalleryReorder,
)
from apps.cms.api.event_updates import (
    SiteEventSessionRevisions,
    SiteEventUpdateAction,
    SiteEventUpdateDetail,
    SiteEventUpdates,
)
from .course_catalog import (
    CourseCatalogPrograms,
    CourseCatalogProgramDetail,
    CourseCatalogProgramPreview,
    CourseCatalogProgramArchive,
    CourseCatalogProgramRestore,
    CourseCatalogCourses,
    CourseCatalogCourseDetail,
    CourseCatalogCourseArchive,
    CourseCatalogCourseRelationships,
    CourseCatalogCourseRelationshipDetail,
    PublicCourseCatalogCourse,
    CourseCatalogAssignments,
    CourseCatalogAssignmentDetail,
    CourseCatalogCurricula,
    CourseCatalogCurriculumDetail,
    CourseCatalogCurriculumPublish,
    PublicCourseCatalog,
    PublicCourseCatalogProgram,
    PublicCourseCatalogCurricula,
    PublicCourseCatalogCurriculum,
)
from .event_categories import SiteEventCategories, SiteEventCategoryDetail
from apps.cms.api.sidebars import SidebarViewSet
from apps.cms.api.menus import MenuViewSet, MenuItemViewSet
from apps.cms.api.menu_delivery import MenuInheritanceDetailView, MenuInheritanceListView
from apps.cms.api.section_templates import SectionTemplateViewSet
from apps.api.posts_api import CategoryViewSet, PostViewSet, TagViewSet

from .views import SiteDomainViewSet, SiteModuleViewSet, SiteViewSet

app_name = "sites"

router = SimpleRouter()
router.register(r"(?P<site_pk>[0-9]+)/sidebars", SidebarViewSet, basename="sidebar")
router.register(r"(?P<site_pk>[0-9]+)/menus/(?P<menu_pk>[0-9a-f-]{36})/items", MenuItemViewSet, basename="menu-item")
router.register(r"(?P<site_pk>[0-9]+)/menus", MenuViewSet, basename="menu")
router.register(r"(?P<site_pk>[0-9]+)/section-templates", SectionTemplateViewSet, basename="section-template")
router.register(r"(?P<site_pk>[^/.]+)/pages", SitePageViewSet, basename="site-page")
router.register(r"(?P<site_pk>[^/.]+)/posts", PostViewSet, basename="site-post")
router.register(r"(?P<site_pk>[^/.]+)/categories", CategoryViewSet, basename="site-category")
router.register(r"(?P<site_pk>[^/.]+)/tags", TagViewSet, basename="site-tag")
router.register(r"(?P<site_pk>[^/.]+)/domains", SiteDomainViewSet, basename="sitedomain")
router.register(r"(?P<site_pk>[^/.]+)/modules", SiteModuleViewSet, basename="sitemodule")
router.register("", SiteViewSet, basename="site")
from apps.cms.api.gebeya import (
    SiteGebeyaCategories,
    SiteGebeyaCategoryDetail,
    SiteGebeyaOrderAction,
    SiteGebeyaOrderDetail,
    SiteGebeyaOrders,
    SiteGebeyaOverview,
    SiteGebeyaProductDetail,
    SiteGebeyaProducts,
    SiteGebeyaReport,
    SiteGebeyaSettings,
)
from apps.cms.api.pay import (
    SitePayCategories,
    SitePayCategoryDetail,
    SitePayMethodDetail,
    SitePayMethods,
    SitePayProviders,
    SitePayReport,
    SitePayServiceDetail,
    SitePayServices,
    SitePayTransactionAction,
    SitePayTransactionDetail,
    SitePayTransactions,
    SitePayTransactionsExport,
)

urlpatterns = [
    path("public/<int:site_pk>/course-catalog/resources/<uuid:resource_id>/file/", PublicCourseCatalogResourceFile.as_view(), name="public-course-catalog-resource-file"),
    path("public/<int:site_pk>/course-catalog/courses/<slug:slug>/", PublicCourseCatalogCourse.as_view(), name="public-course-catalog-course"),
    path("public/<int:site_pk>/course-catalog/curricula/<uuid:stable_id>/", PublicCourseCatalogCurriculum.as_view(), name="public-course-catalog-curriculum-stable"),
    path("public/<int:site_pk>/course-catalog/programs/<slug:slug>/", PublicCourseCatalogProgram.as_view(), name="public-course-catalog-program"),
    path("public/<int:site_pk>/course-catalog/programs/<slug:slug>/curricula/", PublicCourseCatalogCurricula.as_view(), name="public-course-catalog-curricula"),
    path("public/<int:site_pk>/course-catalog/programs/<slug:slug>/curricula/<uuid:stable_id>/", PublicCourseCatalogCurriculum.as_view(), name="public-course-catalog-curriculum"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/preview/", CourseCatalogProgramPreview.as_view(), name="course-catalog-program-preview"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/archive/", CourseCatalogProgramArchive.as_view(), name="course-catalog-program-archive"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/restore/", CourseCatalogProgramRestore.as_view(), name="course-catalog-program-restore"),
    path("public/<int:site_pk>/course-catalog/", PublicCourseCatalog.as_view(), name="public-course-catalog"),
    path("<int:site_pk>/course-catalog/programs/", CourseCatalogPrograms.as_view(), name="course-catalog-programs"),
    path("<int:site_pk>/course-catalog/available-documents/", CourseCatalogAvailableDocuments.as_view(), name="course-catalog-available-documents"),
    path("<int:site_pk>/course-catalog/<str:owner_type>/<int:owner_id>/resources/reorder/", CourseCatalogResourceReorder.as_view(), name="course-catalog-resources-reorder"),
    path("<int:site_pk>/course-catalog/<str:owner_type>/<int:owner_id>/resources/<uuid:resource_id>/", CourseCatalogResourceDetail.as_view(), name="course-catalog-resource-detail"),
    path("<int:site_pk>/course-catalog/<str:owner_type>/<int:owner_id>/resources/", CourseCatalogResources.as_view(), name="course-catalog-resources"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/", CourseCatalogProgramDetail.as_view(), name="course-catalog-program-detail"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/assignments/", CourseCatalogAssignments.as_view(), name="course-catalog-assignments"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/assignments/<int:assignment_id>/", CourseCatalogAssignmentDetail.as_view(), name="course-catalog-assignment-detail"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/curriculum/", CourseCatalogCurricula.as_view(), name="course-catalog-curricula"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/curriculum/<int:curriculum_id>/", CourseCatalogCurriculumDetail.as_view(), name="course-catalog-curriculum-detail"),
    path("<int:site_pk>/course-catalog/programs/<int:program_id>/curriculum/<int:curriculum_id>/publish/", CourseCatalogCurriculumPublish.as_view(), name="course-catalog-curriculum-publish"),
    path("<int:site_pk>/course-catalog/courses/", CourseCatalogCourses.as_view(), name="course-catalog-courses"),
    path("<int:site_pk>/course-catalog/courses/<int:course_id>/", CourseCatalogCourseDetail.as_view(), name="course-catalog-course-detail"),
    path("<int:site_pk>/course-catalog/courses/<int:course_id>/relationships/", CourseCatalogCourseRelationships.as_view(), name="course-catalog-course-relationships"),
    path("<int:site_pk>/course-catalog/courses/<int:course_id>/relationships/<int:relationship_id>/", CourseCatalogCourseRelationshipDetail.as_view(), name="course-catalog-course-relationship-detail"),
    path("<int:site_pk>/course-catalog/courses/<int:course_id>/archive/", CourseCatalogCourseArchive.as_view(), name="course-catalog-course-archive"),
    path("<int:site_pk>/event-categories/", SiteEventCategories.as_view(), name="site-event-categories"),
    path("<int:site_pk>/event-categories/<uuid:category_id>/", SiteEventCategoryDetail.as_view(), name="site-event-category-detail"),
    path("<int:site_pk>/events/", SiteEvents.as_view(), name="site-events"),
    path("<int:site_pk>/events/<uuid:event_id>/", SiteEventDetail.as_view(), name="site-event-detail"),
    path("<int:site_pk>/events/<uuid:event_id>/preview/", SiteEventPreview.as_view(), name="site-event-preview"),
    path("<int:site_pk>/events/starters/", SiteEventStarters.as_view(), name="site-event-starters"),
    path("<int:site_pk>/event-managers/", SiteEventManagerDirectory.as_view(), name="site-event-manager-directory"),
    path("<int:site_pk>/events/<uuid:event_id>/managers/", SiteEventManagers.as_view(), name="site-event-managers"),
    path(
        "<int:site_pk>/events/<uuid:event_id>/managers/<int:user_id>/",
        SiteEventManagerDetail.as_view(),
        name="site-event-manager-detail",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/attendance/",
        SiteEventSessionAttendance.as_view(),
        name="site-event-session-attendance",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/attendance/<uuid:registration_id>/",
        SiteEventSessionAttendanceUndo.as_view(),
        name="site-event-session-attendance-undo",
    ),
    path("<int:site_pk>/staff-publications/", SiteStaffPublications.as_view(), name="site-staff-publications"),
    path(
        "<int:site_pk>/staff-publications/<uuid:publication_id>/",
        SiteStaffPublicationDetail.as_view(),
        name="site-staff-publication-detail",
    ),
    path("<int:site_pk>/pay/categories/", SitePayCategories.as_view(), name="site-pay-categories"),
    path("<int:site_pk>/pay/categories/<uuid:category_id>/", SitePayCategoryDetail.as_view(), name="site-pay-category"),
    path("<int:site_pk>/pay/services/", SitePayServices.as_view(), name="site-pay-services"),
    path("<int:site_pk>/pay/services/<uuid:service_id>/", SitePayServiceDetail.as_view(), name="site-pay-service"),
    path("<int:site_pk>/pay/methods/", SitePayMethods.as_view(), name="site-pay-methods"),
    path("<int:site_pk>/pay/providers/", SitePayProviders.as_view(), name="site-pay-providers"),
    path("<int:site_pk>/pay/methods/<uuid:method_id>/", SitePayMethodDetail.as_view(), name="site-pay-method"),
    path("<int:site_pk>/pay/transactions/", SitePayTransactions.as_view(), name="site-pay-transactions"),
    path("<int:site_pk>/pay/transactions/export/", SitePayTransactionsExport.as_view(), name="site-pay-transactions-export"),
    path("<int:site_pk>/pay/transactions/<uuid:transaction_id>/", SitePayTransactionDetail.as_view(), name="site-pay-transaction"),
    path("<int:site_pk>/pay/transactions/<uuid:transaction_id>/<str:action>/", SitePayTransactionAction.as_view(), name="site-pay-transaction-action"),
    path("<int:site_pk>/pay/report/", SitePayReport.as_view(), name="site-pay-report"),
    path("<int:site_pk>/gebeya/", SiteGebeyaOverview.as_view(), name="site-gebeya-overview"),
    path("<int:site_pk>/gebeya/settings/", SiteGebeyaSettings.as_view(), name="site-gebeya-settings"),
    path("<int:site_pk>/gebeya/categories/", SiteGebeyaCategories.as_view(), name="site-gebeya-categories"),
    path("<int:site_pk>/gebeya/categories/<uuid:category_id>/", SiteGebeyaCategoryDetail.as_view(), name="site-gebeya-category"),
    path("<int:site_pk>/gebeya/products/", SiteGebeyaProducts.as_view(), name="site-gebeya-products"),
    path("<int:site_pk>/gebeya/products/<uuid:product_id>/", SiteGebeyaProductDetail.as_view(), name="site-gebeya-product"),
    path("<int:site_pk>/gebeya/orders/", SiteGebeyaOrders.as_view(), name="site-gebeya-orders"),
    path("<int:site_pk>/gebeya/orders/<uuid:order_id>/", SiteGebeyaOrderDetail.as_view(), name="site-gebeya-order"),
    path("<int:site_pk>/gebeya/orders/<uuid:order_id>/<str:action>/", SiteGebeyaOrderAction.as_view(), name="site-gebeya-order-action"),
    path("<int:site_pk>/gebeya/report/", SiteGebeyaReport.as_view(), name="site-gebeya-report"),
    path("<int:site_pk>/whoswho/", SiteWhoProfiles.as_view(), name="site-whoswho-profiles"),
    path("<int:site_pk>/whoswho/<uuid:profile_id>/", SiteWhoProfileDetail.as_view(), name="site-whoswho-profile-detail"),
    path("<int:site_pk>/whoswho/<uuid:profile_id>/documents/<uuid:document_id>/file/", SiteWhoDocumentFile.as_view(), name="site-whoswho-document-file"),
    path("<int:site_pk>/whoswho/<uuid:profile_id>/<str:action>/", SiteWhoProfileAction.as_view(), name="site-whoswho-profile-action"),
    path("<int:site_pk>/staff-profiles/", SiteStaffProfiles.as_view(), name="site-staff-profiles"),
    path("<int:site_pk>/staff-profiles/<uuid:profile_id>/", SiteStaffProfileDetail.as_view(), name="site-staff-profile-detail"),
    path("<int:site_pk>/staff-profiles/<uuid:profile_id>/preview/", SiteStaffProfilePreview.as_view(), name="site-staff-profile-preview"),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/affiliations/",
        SiteStaffAffiliations.as_view(),
        name="site-staff-affiliations",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/affiliations/<uuid:affiliation_id>/",
        SiteStaffAffiliationDetail.as_view(),
        name="site-staff-affiliation-detail",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/leadership/",
        SiteStaffLeadership.as_view(),
        name="site-staff-leadership",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/leadership/<uuid:assignment_id>/",
        SiteStaffLeadershipDetail.as_view(),
        name="site-staff-leadership-detail",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/qualifications/",
        SiteStaffQualifications.as_view(),
        name="site-staff-qualifications",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/qualifications/reorder/",
        SiteStaffQualificationsReorder.as_view(),
        name="site-staff-qualifications-reorder",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/qualifications/<uuid:qualification_id>/",
        SiteStaffQualificationDetail.as_view(),
        name="site-staff-qualification-detail",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/experiences/",
        SiteStaffExperiences.as_view(),
        name="site-staff-experiences",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/experiences/reorder/",
        SiteStaffExperiencesReorder.as_view(),
        name="site-staff-experiences-reorder",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/experiences/<uuid:experience_id>/",
        SiteStaffExperienceDetail.as_view(),
        name="site-staff-experience-detail",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/research-keywords/",
        SiteStaffProfileKeywords.as_view(),
        name="site-staff-research-keywords",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/publications/",
        SiteStaffProfilePublications.as_view(),
        name="site-staff-profile-publications",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/publications/reorder/",
        SiteStaffProfilePublicationsReorder.as_view(),
        name="site-staff-profile-publications-reorder",
    ),
    path(
        "<int:site_pk>/staff-profiles/<uuid:profile_id>/publications/<uuid:association_id>/",
        SiteStaffProfilePublicationDetail.as_view(),
        name="site-staff-profile-publication-detail",
    ),
    path("<int:site_pk>/staff-profiles/<uuid:profile_id>/<str:action>/", SiteStaffProfileAction.as_view(), name="site-staff-profile-action"),
    path("<int:site_pk>/vacancy-categories/", SiteVacancyCategories.as_view(), name="site-vacancy-categories"),
    path("<int:site_pk>/vacancy-categories/seed-defaults/", SiteVacancyCategorySeedDefaults.as_view(), name="site-vacancy-categories-seed"),
    path("<int:site_pk>/vacancy-categories/<uuid:category_id>/", SiteVacancyCategoryDetail.as_view(), name="site-vacancy-category-detail"),
    path("<int:site_pk>/vacancies/", SiteVacancies.as_view(), name="site-vacancies"),
    path("<int:site_pk>/vacancies/organizations/", SiteVacancyOrganizations.as_view(), name="site-vacancy-organizations"),
    path("<int:site_pk>/vacancies/overview/", SiteVacancyOverview.as_view(), name="site-vacancy-overview"),
    path("<int:site_pk>/vacancies/export/", SiteVacancyExport.as_view(), name="site-vacancy-export"),
    path(
        "<int:site_pk>/vacancies/available-documents/",
        SiteVacancyAvailableDocuments.as_view(),
        name="site-vacancy-available-documents",
    ),
    path("<int:site_pk>/vacancies/<uuid:vacancy_id>/", SiteVacancyDetail.as_view(), name="site-vacancy-detail"),
    path("<int:site_pk>/vacancies/<uuid:vacancy_id>/preview/", SiteVacancyPreview.as_view(), name="site-vacancy-preview"),
    path("<int:site_pk>/vacancies/<uuid:vacancy_id>/history/", SiteVacancyHistory.as_view(), name="site-vacancy-history"),
    path("<int:site_pk>/vacancies/<uuid:vacancy_id>/duplicate/", SiteVacancyDuplicate.as_view(), name="site-vacancy-duplicate"),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/documents/",
        SiteVacancyDocuments.as_view(),
        name="site-vacancy-documents",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/documents/reorder/",
        SiteVacancyDocumentReorder.as_view(),
        name="site-vacancy-documents-reorder",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/documents/<uuid:attachment_id>/",
        SiteVacancyDocumentDetail.as_view(),
        name="site-vacancy-document-detail",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/",
        SiteVacancyNotices.as_view(),
        name="site-vacancy-notices",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/reorder/",
        SiteVacancyNoticeReorder.as_view(),
        name="site-vacancy-notices-reorder",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/<uuid:notice_id>/",
        SiteVacancyNoticeDetail.as_view(),
        name="site-vacancy-notice-detail",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/<uuid:notice_id>/publish/",
        SiteVacancyNoticePublish.as_view(),
        name="site-vacancy-notice-publish",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/<uuid:notice_id>/withdraw/",
        SiteVacancyNoticeWithdraw.as_view(),
        name="site-vacancy-notice-withdraw",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/<uuid:notice_id>/history/",
        SiteVacancyNoticeHistory.as_view(),
        name="site-vacancy-notice-history",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/<uuid:notice_id>/documents/",
        SiteVacancyNoticeDocuments.as_view(),
        name="site-vacancy-notice-documents",
    ),
    path(
        "<int:site_pk>/vacancies/<uuid:vacancy_id>/notices/<uuid:notice_id>/documents/<uuid:attachment_id>/",
        SiteVacancyNoticeDocumentDetail.as_view(),
        name="site-vacancy-notice-document-detail",
    ),
    path("<int:site_pk>/vacancies/<uuid:vacancy_id>/<str:action>/", SiteVacancyAction.as_view(), name="site-vacancy-action"),
    path("<int:site_pk>/events/<uuid:event_id>/registrations/", SiteEventRegistrations.as_view(), name="site-event-registrations"),
    path(
        "<int:site_pk>/events/<uuid:event_id>/registrations/export/",
        SiteEventRegistrationsExport.as_view(),
        name="site-event-registrations-export",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/registrations/<uuid:registration_id>/",
        SiteEventRegistrationDetail.as_view(),
        name="site-event-registration-detail",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/registrations/<uuid:registration_id>/badge/",
        SiteEventRegistrationBadge.as_view(),
        name="site-event-registration-badge",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/attendance/",
        SiteEventAttendanceList.as_view(),
        name="site-event-attendance",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/attendance/check-in/",
        SiteEventCheckIn.as_view(),
        name="site-event-attendance-check-in",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/attendance/scan/",
        SiteEventCheckInScan.as_view(),
        name="site-event-attendance-scan",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/attendance/<uuid:registration_id>/check-out/",
        SiteEventCheckOut.as_view(),
        name="site-event-attendance-check-out",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/report/",
        SiteEventReport.as_view(),
        name="site-event-report",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/report/export/",
        SiteEventReportExport.as_view(),
        name="site-event-report-export",
    ),
    path("<int:site_pk>/events/<uuid:event_id>/updates/", SiteEventUpdates.as_view(), name="site-event-updates"),
    path(
        "<int:site_pk>/events/<uuid:event_id>/updates/<uuid:update_id>/",
        SiteEventUpdateDetail.as_view(),
        name="site-event-update-detail",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/updates/<uuid:update_id>/action/",
        SiteEventUpdateAction.as_view(),
        name="site-event-update-action",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/revisions/",
        SiteEventSessionRevisions.as_view(),
        name="site-event-session-revisions",
    ),
    path("<int:site_pk>/events/<uuid:event_id>/gallery/", SiteEventGallery.as_view(), name="site-event-gallery"),
    path(
        "<int:site_pk>/events/<uuid:event_id>/gallery/reorder/",
        SiteEventGalleryReorder.as_view(),
        name="site-event-gallery-reorder",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/gallery/<uuid:image_id>/",
        SiteEventGalleryDetail.as_view(),
        name="site-event-gallery-detail",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/gallery/<uuid:image_id>/publish/",
        SiteEventGalleryPublish.as_view(),
        name="site-event-gallery-publish",
    ),
    path("<int:site_pk>/events/<uuid:event_id>/resources/", SiteEventResources.as_view(), name="site-event-resources"),
    path(
        "<int:site_pk>/events/<uuid:event_id>/resources/reorder/",
        SiteEventResourcesReorder.as_view(),
        name="site-event-resources-reorder",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/resources/<uuid:resource_id>/",
        SiteEventResourceDetail.as_view(),
        name="site-event-resource-detail",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/resources/<uuid:resource_id>/visibility/",
        SiteEventResourceVisibility.as_view(),
        name="site-event-resource-visibility",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/resources/<uuid:resource_id>/file/",
        SiteEventResourceFile.as_view(),
        name="site-event-resource-file",
    ),
    path("<int:site_pk>/events/<uuid:event_id>/people/", SiteEventPeople.as_view(), name="site-event-people"),
    path(
        "<int:site_pk>/events/<uuid:event_id>/people/<uuid:person_id>/",
        SiteEventPersonDetail.as_view(),
        name="site-event-person-detail",
    ),
    path("<int:site_pk>/events/<uuid:event_id>/sessions/", SiteEventSessions.as_view(), name="site-event-sessions"),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/reorder/",
        SiteEventSessionsReorder.as_view(),
        name="site-event-sessions-reorder",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/",
        SiteEventSessionDetail.as_view(),
        name="site-event-session-detail",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/people/",
        SiteEventSessionPeople.as_view(),
        name="site-event-session-people",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/people/reorder/",
        SiteEventSessionPeopleReorder.as_view(),
        name="site-event-session-people-reorder",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/people/<uuid:assignment_id>/",
        SiteEventSessionPersonDetail.as_view(),
        name="site-event-session-person-detail",
    ),
    path(
        "<int:site_pk>/events/<uuid:event_id>/sessions/<uuid:session_id>/<str:action>/",
        SiteEventSessionAction.as_view(),
        name="site-event-session-action",
    ),
    path("<int:site_pk>/events/<uuid:event_id>/<str:action>/", SiteEventAction.as_view(), name="site-event-action"),
    path("<int:site_pk>/assistant/chat/", SiteAssistantChat.as_view(), name="site-assistant-chat"),
    path("<int:site_pk>/assistant/conversations/", SiteAssistantConversationList.as_view(), name="site-assistant-conversations"),
    path("<int:site_pk>/assistant/conversations/<uuid:conversation_id>/", SiteAssistantConversationDetail.as_view(), name="site-assistant-conversation-detail"),
    path("<int:site_pk>/assistant/analytics/", SiteAssistantAnalytics.as_view(), name="site-assistant-analytics"),
    path("<int:site_pk>/assistant/appearance/", SiteAssistantAppearanceView.as_view(), name="site-assistant-appearance"),
    path("<int:site_pk>/assistant/feedback/", SiteAssistantFeedback.as_view(), name="site-assistant-feedback"),
    path("<int:site_pk>/assistant/categories/", SiteKnowledgeCategories.as_view(), name="site-knowledge-categories"),
    path("<int:site_pk>/assistant/articles/", SiteKnowledgeArticles.as_view(), name="site-knowledge-articles"),
    path("<int:site_pk>/assistant/articles/<uuid:article_id>/", SiteKnowledgeArticleDetail.as_view(), name="site-knowledge-article-detail"),
    path("<int:site_pk>/documents/categories/", SiteDocumentCategories.as_view(), name="site-document-categories"),
    path("<int:site_pk>/documents/categories/<uuid:category_id>/", SiteDocumentCategoryDetail.as_view(), name="site-document-category-detail"),
    path("<int:site_pk>/documents/", SiteDocuments.as_view(), name="site-documents"),
    path("<int:site_pk>/documents/<uuid:document_id>/", SiteDocumentDetail.as_view(), name="site-document-detail"),
    path("<int:site_pk>/documents/<uuid:document_id>/file/", SiteDocumentFilePreview.as_view(), name="site-document-file-preview"),
    path("<int:site_pk>/documents/<uuid:document_id>/<str:action>/", SiteDocumentWorkflow.as_view(), name="site-document-workflow"),
    path("<int:site_pk>/homepage-templates/", HomepageTemplateCatalogue.as_view(), name="homepage-template-catalogue"),
    path("<int:site_pk>/homepage-templates/prepare/", HomepageTemplatePrepare.as_view(), name="homepage-template-prepare"),
    path("<int:site_pk>/homepage-templates/apply/", HomepageTemplateApply.as_view(), name="homepage-template-apply"),
    path(
        "<int:site_pk>/menu-inheritance/",
        MenuInheritanceListView.as_view(),
        name="menu-inheritance-list",
    ),
    path(
        "<int:site_pk>/menu-inheritance/<str:location>/",
        MenuInheritanceDetailView.as_view(),
        name="menu-inheritance-detail",
    ),
    *router.urls,
]
