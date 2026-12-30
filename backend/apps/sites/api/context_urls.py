"""Public site-resolution context. Not an administration collection."""
from django.urls import path

from apps.cms.api.menu_delivery import PublicMenusView
from apps.cms.api.public import (
    PublicHomepageView,
    PublicPageDetailView,
    PublicPageListView,
    PublicPostDetailView,
    PublicPostListView,
    PublicCategoryArchiveView,
    PublicDocumentCategoriesView,
    PublicDocumentListView,
    PublicDocumentFileView,
)
from apps.sites.api.course_catalog_resources import PublicSiteCourseCatalogResourceFile

from apps.cms.api.assistant import (
    PublicAssistantConversationDetail,
    PublicAssistantConversationList,
    PublicAssistantAppearance,
    PublicAssistantChat,
    PublicAssistantFeedback,
)
from apps.cms.api.public_search import PublicSearch
from apps.cms.api.events import (
    PublicSiteEvents,
    PublicSiteEventDetail,
    PublicSiteEventsCalendar,
    PublicSiteEventCategories,
)
from apps.cms.api.event_sessions import PublicSiteEventAgenda
from apps.cms.api.event_people import PublicSiteEventSpeakers
from apps.cms.api.event_registrations import (
    PublicSiteEventRegistrations,
    PublicSiteEventRegistrationCancel,
    PublicSiteEventBadgeLookup,
)
from apps.cms.api.event_resources import (
    PublicSiteEventResourceEntitlement,
    PublicSiteEventResourceFile,
    PublicSiteEventResources,
)
from apps.cms.api.event_gallery import PublicSiteEventGallery
from apps.cms.api.event_updates import PublicSiteEventNotices, PublicSiteEventUpdates
from apps.cms.api.public_staff import PublicSiteStaffProfiles, PublicSiteStaffProfileDetail
from apps.cms.api.whoswho import (
    PublicWhoApplicationDocuments,
    PublicWhoApplicationDraft,
    PublicWhoApplicationStatus,
    PublicWhoApplicationSubmit,
    PublicWhoApplications,
    PublicWhoHome,
    PublicWhoProfileDetail,
    PublicWhoProfiles,
)
from apps.cms.api.job_documents import PublicSiteJobNoticeDocumentFile
from apps.cms.api.job_notices import (
    PublicSiteJobNoticeFollowUpDocumentFile,
    PublicSiteJobNoticeFollowUps,
)
from apps.cms.api.public_jobs import (
    PublicSiteJobNoticeCategories,
    PublicSiteJobNoticeDetail,
    PublicSiteJobNotices,
)
from .public_course_catalog import (
    PublicSiteCourseCatalog,
    PublicSiteCourseCatalogCourse,
    PublicSiteCourseCatalogCurricula,
    PublicSiteCourseCatalogCurriculum,
    PublicSiteCourseCatalogCourses,
    PublicSiteCourseCatalogProgram,
)
from apps.cms.api.staff_leadership import PublicSiteLeadership
from .context import SiteContextView
from apps.media.delivery import PublicMediaImage
from apps.cms.api.widget_runtime import PublicWidgetData, PublicSiteLogo, PublicContact

from apps.cms.api.gebeya import (
    PublicGebeyaCheckout,
    PublicGebeyaHome,
    PublicGebeyaDownload,
    PublicGebeyaOrder,
    PublicGebeyaOrderCancel,
    PublicGebeyaOrderReference,
    PublicGebeyaProductDetail,
    PublicGebeyaProducts,
)
from apps.cms.api.pay import (
    PublicPayCancel,
    PublicPayCheckout,
    PublicPayHome,
    PublicPayChooseMethod,
    PublicPayReceipt,
    PublicPayReference,
    PublicPayServiceDetail,
    PublicPayServices,
    PublicPayStart,
    PublicPayTransaction,
    PublicPayTestCheckout,
    PublicPayVerify,
)

app_name = "site_context"
urlpatterns = [
    path("search/", PublicSearch.as_view(), name="public-search"),
    path("widgets/", PublicWidgetData.as_view(), name="public-widget-data"),
    path("identity/logo/", PublicSiteLogo.as_view(), name="public-site-logo"),
    path("contact/<uuid:page_id>/<str:form_code>/", PublicContact.as_view(), name="public-contact"),
    path("media/<uuid:asset_id>/", PublicMediaImage.as_view(), name="public-media-image"),
    path("", SiteContextView.as_view(), name="site-context"),
    path("menus/", PublicMenusView.as_view(), name="public-menus"),
    path("pages/", PublicPageListView.as_view(), name="public-page-list"),
    path("posts/categories/<slug:category_slug>/", PublicCategoryArchiveView.as_view(), name="public-category-archive"),
    path("posts/", PublicPostListView.as_view(), name="public-post-list"),
    path("documents/categories/", PublicDocumentCategoriesView.as_view(), name="public-document-categories"),
    path("documents/", PublicDocumentListView.as_view(), name="public-document-list"),
    path("documents/<uuid:document_id>/file/", PublicDocumentFileView.as_view(), name="public-document-file"),
    path("pay/", PublicPayHome.as_view(), name="public-pay-home"),
    path("pay/services/", PublicPayServices.as_view(), name="public-pay-services"),
    path("pay/services/<slug:slug>/", PublicPayServiceDetail.as_view(), name="public-pay-service"),
    path("pay/checkout/", PublicPayCheckout.as_view(), name="public-pay-checkout"),
    path("pay/payments/<str:reference>/", PublicPayTransaction.as_view(), name="public-pay-transaction"),
    path("pay/payments/<str:reference>/start/", PublicPayStart.as_view(), name="public-pay-start"),
    path("pay/payments/<str:reference>/method/", PublicPayChooseMethod.as_view(), name="public-pay-choose-method"),
    path("pay/payments/<str:reference>/reference/", PublicPayReference.as_view(), name="public-pay-reference"),
    path("pay/payments/<str:reference>/cancel/", PublicPayCancel.as_view(), name="public-pay-cancel"),
    path("pay/payments/<str:reference>/receipt/", PublicPayReceipt.as_view(), name="public-pay-receipt"),
    path("pay/verify/<str:token>/", PublicPayVerify.as_view(), name="public-pay-verify"),
    path("pay/test-checkout/<str:reference>/", PublicPayTestCheckout.as_view(), name="public-pay-test-checkout"),
    path("gebeya/", PublicGebeyaHome.as_view(), name="public-gebeya-home"),
    path("gebeya/products/", PublicGebeyaProducts.as_view(), name="public-gebeya-products"),
    path("gebeya/products/<slug:slug>/", PublicGebeyaProductDetail.as_view(), name="public-gebeya-product"),
    path("gebeya/checkout/", PublicGebeyaCheckout.as_view(), name="public-gebeya-checkout"),
    path("gebeya/download/<str:token>/", PublicGebeyaDownload.as_view(), name="public-gebeya-download"),
    path("gebeya/orders/<str:reference>/", PublicGebeyaOrder.as_view(), name="public-gebeya-order"),
    path("gebeya/orders/<str:reference>/reference/", PublicGebeyaOrderReference.as_view(), name="public-gebeya-order-reference"),
    path("gebeya/orders/<str:reference>/cancel/", PublicGebeyaOrderCancel.as_view(), name="public-gebeya-order-cancel"),
    path("whoswho/", PublicWhoHome.as_view(), name="public-whoswho-home"),
    path("whoswho/profiles/", PublicWhoProfiles.as_view(), name="public-whoswho-profiles"),
    path("whoswho/profiles/<slug:slug>/", PublicWhoProfileDetail.as_view(), name="public-whoswho-profile"),
    path("whoswho/applications/", PublicWhoApplications.as_view(), name="public-whoswho-applications"),
    path("whoswho/applications/draft/", PublicWhoApplicationDraft.as_view(), name="public-whoswho-application-draft"),
    path("whoswho/applications/documents/", PublicWhoApplicationDocuments.as_view(), name="public-whoswho-application-documents"),
    path("whoswho/applications/submit/", PublicWhoApplicationSubmit.as_view(), name="public-whoswho-application-submit"),
    path("whoswho/applications/status/", PublicWhoApplicationStatus.as_view(), name="public-whoswho-application-status"),
    path("staff/", PublicSiteStaffProfiles.as_view(), name="public-staff-list"),
    path("leadership/", PublicSiteLeadership.as_view(), name="public-leadership-list"),
    path("staff/<slug:slug>/", PublicSiteStaffProfileDetail.as_view(), name="public-staff-detail"),
    path("course-catalog/", PublicSiteCourseCatalog.as_view(), name="public-course-catalog-list"),
    path(
        "course-catalog/programs/<uuid:stable_id>/",
        PublicSiteCourseCatalogProgram.as_view(),
        name="public-course-catalog-program-detail",
    ),
    path("course-catalog/programs/<uuid:stable_id>/curricula/", PublicSiteCourseCatalogCurricula.as_view(), name="public-course-catalog-program-curricula"),
    path("course-catalog/programs/<uuid:stable_id>/curricula/<uuid:version_id>/", PublicSiteCourseCatalogCurriculum.as_view(), name="public-course-catalog-program-curriculum"),
    path("course-catalog/courses/", PublicSiteCourseCatalogCourses.as_view(), name="public-course-catalog-courses"),
    path("course-catalog/courses/<slug:slug>/", PublicSiteCourseCatalogCourse.as_view(), name="public-course-catalog-course-detail"),
    path("course-catalog/resources/<uuid:resource_id>/file/", PublicSiteCourseCatalogResourceFile.as_view(), name="public-course-catalog-resource-file"),
    path("jobs/categories/", PublicSiteJobNoticeCategories.as_view(), name="public-jobs-categories"),
    path("jobs/", PublicSiteJobNotices.as_view(), name="public-jobs-list"),
    path(
        "jobs/<slug:slug>/documents/<uuid:attachment_id>/file/",
        PublicSiteJobNoticeDocumentFile.as_view(),
        name="public-jobs-document-file",
    ),
    path(
        "jobs/<slug:slug>/notices/",
        PublicSiteJobNoticeFollowUps.as_view(),
        name="public-jobs-notices-list",
    ),
    path(
        "jobs/<slug:slug>/notices/<uuid:notice_id>/documents/<uuid:attachment_id>/file/",
        PublicSiteJobNoticeFollowUpDocumentFile.as_view(),
        name="public-jobs-notice-document-file",
    ),
    path("jobs/<slug:slug>/", PublicSiteJobNoticeDetail.as_view(), name="public-jobs-detail"),
    path("events/", PublicSiteEvents.as_view(), name="public-event-list"),
    path("events/calendar/", PublicSiteEventsCalendar.as_view(), name="public-event-calendar"),
    path("events/categories/", PublicSiteEventCategories.as_view(), name="public-event-categories"),
    path("events/<slug:slug>/agenda/", PublicSiteEventAgenda.as_view(), name="public-event-agenda"),
    path("events/<slug:slug>/speakers/", PublicSiteEventSpeakers.as_view(), name="public-event-speakers"),
    path("events/<slug:slug>/registrations/", PublicSiteEventRegistrations.as_view(), name="public-event-registrations"),
    path("events/<slug:slug>/registrations/cancel/", PublicSiteEventRegistrationCancel.as_view(), name="public-event-registration-cancel"),
    path("events/<slug:slug>/badge/", PublicSiteEventBadgeLookup.as_view(), name="public-event-badge-lookup"),
    path("events/<slug:slug>/updates/", PublicSiteEventUpdates.as_view(), name="public-event-updates"),
    path("events/<slug:slug>/notices/", PublicSiteEventNotices.as_view(), name="public-event-notices"),
    path("events/<slug:slug>/gallery/", PublicSiteEventGallery.as_view(), name="public-event-gallery"),
    path("events/<slug:slug>/resources/", PublicSiteEventResources.as_view(), name="public-event-resources"),
    path(
        "events/<slug:slug>/resources/<uuid:resource_id>/entitlement/",
        PublicSiteEventResourceEntitlement.as_view(),
        name="public-event-resource-entitlement",
    ),
    path(
        "events/<slug:slug>/resources/<uuid:resource_id>/file/",
        PublicSiteEventResourceFile.as_view(),
        name="public-event-resource-file",
    ),
    path("events/<slug:slug>/", PublicSiteEventDetail.as_view(), name="public-event-detail"),
    path("posts/<slug:post_slug>/", PublicPostDetailView.as_view(), name="public-post-detail"),
    path("assistant/chat/", PublicAssistantChat.as_view(), name="public-assistant-chat"),
    path("assistant/appearance/", PublicAssistantAppearance.as_view(), name="public-assistant-appearance"),
    path("assistant/feedback/", PublicAssistantFeedback.as_view(), name="public-assistant-feedback"),
    path("assistant/conversations/", PublicAssistantConversationList.as_view(), name="public-assistant-conversations"),
    path("assistant/conversations/<uuid:conversation_id>/", PublicAssistantConversationDetail.as_view(), name="public-assistant-conversation-detail"),
    path(
        "homepage/",
        PublicHomepageView.as_view(),
        name="public-homepage",
    ),
    path(
        "pages/<path:page_path>/",
        PublicPageDetailView.as_view(),
        name="public-page-detail",
    ),
]
