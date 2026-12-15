const byId = (id) => document.getElementById(id);
const departmentSelect = byId("department");
const moduleSelect = byId("module");
const profileSelect = byId("profile");
const purposeSelect = byId("purpose");
const profileWrap = byId("profile-wrap");
const purposeWrap = byId("purpose-wrap");
const notice = byId("notice");
let manifest;

function option(label, value, rank = "") {
  const node = document.createElement("option");
  node.value = value;
  node.textContent = label;
  if (rank) node.dataset.rank = rank;
  return node;
}
function fill(select, items, getLabel, getValue) {
  select.replaceChildren(option("Select…", ""));
  for (const item of items) select.append(option(getLabel(item), getValue(item)));
}
function selectedDepartment() {
  return manifest.departments.find((item) => item.id === departmentSelect.value);
}
function selectedModule() {
  return selectedDepartment()?.modules.find((item) => item.moduleId === moduleSelect.value);
}
function profileChoices() {
  const module = selectedModule();
  return (module?.profiles ?? []).flatMap(profile =>
    (profile.rankOptions ?? [profile.rank ?? profile.label]).map(rank => ({ profile, rank }))
  );
}
function selectedChoice() {
  return profileChoices().find(choice => profileSelect.value === `${choice.profile.id}::${choice.rank}`);
}
function updateSummary() {
  const department = selectedDepartment();
  const module = selectedModule();
  const choice = selectedChoice();
  const purpose = purposeSelect.value;
  byId("summary-title").textContent = module ? module.label : "No module selected";
  byId("summary-department").textContent = department?.label ?? "—";
  byId("summary-module").textContent = module?.label ?? "—";
  byId("summary-profile").textContent = choice?.rank ?? "—";
  byId("summary-purpose").textContent = purpose || (choice?.profile.purposes?.length === 1 ? choice.profile.purposes[0] : "—");
}
function onDepartmentChange() {
  const department = selectedDepartment();
  fill(moduleSelect, department?.modules ?? [], item => item.label, item => item.moduleId);
  moduleSelect.disabled = !department;
  onModuleChange();
}
function onModuleChange() {
  const choices = profileChoices();
  profileSelect.replaceChildren(option("Select…", ""));
  for (const choice of choices) {
    const value = `${choice.profile.id}::${choice.rank}`;
    profileSelect.append(option(choice.rank, value));
  }
  profileWrap.hidden = choices.length === 0;
  onProfileChange();
}
function onProfileChange() {
  const choice = selectedChoice();
  const purposes = choice?.profile.purposes ?? [];
  purposeWrap.hidden = purposes.length < 2;
  if (purposes.length > 1) fill(purposeSelect, purposes, value => value, value => value);
  else purposeSelect.replaceChildren(option(purposes[0] ?? "—", purposes[0] ?? ""));
  updateSummary();
  notice.textContent = choice ? "Profile loaded from the module manifest. Interview launch and data services are intentionally not connected in this preview." : "Select a rank / profile to review the available interview purpose.";
}
departmentSelect.addEventListener("change", onDepartmentChange);
moduleSelect.addEventListener("change", onModuleChange);
profileSelect.addEventListener("change", onProfileChange);
purposeSelect.addEventListener("change", updateSummary);

try {
  const response = await fetch("./module-manifest.json", { cache: "no-store" });
  if (!response.ok) throw new Error(`Manifest request failed: HTTP ${response.status}`);
  manifest = await response.json();
  if (!Array.isArray(manifest.departments)) throw new Error("Invalid module manifest: departments missing");
  fill(departmentSelect, manifest.departments, item => item.label, item => item.id);
  notice.textContent = "Module registry loaded. Select a department to begin.";
} catch (error) {
  departmentSelect.replaceChildren(option("Registry unavailable", ""));
  notice.classList.add("error");
  notice.textContent = `Could not load module registry: ${error.message}`;
}
