from apps.sites.models import Site
from apps.sites.models.course_catalog import CourseCatalogProgram

s = Site.objects.get(code="UOG-COI")
p = CourseCatalogProgram.objects.get(site=s, code="MSC-IT")
p.admission_requirements = (
    "<p>Candidates for the MSc program must have a four-year bachelor's degree "
    "from a recognized college or university, as well as pass the department's entrance exam.</p>"
)
p.external_references = [
    {"label": "Source programme page", "url": "https://coi.uog.edu.et/it-msc-programs/"},
]
p.full_clean(exclude={"created_by", "updated_by"})
p.save()
print("patched", p.code)
