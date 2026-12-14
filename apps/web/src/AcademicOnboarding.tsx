import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from './auth';
import { apiRequest } from './api';

interface University { id: string; name: string; slug: string; countryCode: string }
interface Faculty { id: string; name: string; slug: string }
interface Department { id: string; name: string; slug: string }
interface ProgrammeLevel { id: string; code: string; label: string | null; ordinal: number; semesters: Semester[] }
interface Semester { id: string; code: string; label: string; ordinal: number }
interface Programme { id: string; name: string; slug: string; levels: ProgrammeLevel[] }
interface DepartmentDetails { programmes: Programme[] }
interface AcademicProfile {
  universityId: string | null;
  facultyId: string | null;
  departmentId: string | null;
  programmeId: string | null;
  currentLevelId: string | null;
  currentSemesterId: string | null;
  university?: University | null;
}
interface AcademicProfileInput extends Omit<AcademicProfile, 'university'> {}
interface CountryOption { code: string; label: string }
interface UserProfileFields { username: string | null; avatarUrl: string | null; bio: string | null; githubUrl: string | null; linkedInUrl: string | null }
interface UserPreferences { resourceKinds: string[]; learningInterests: string[]; learningGoals: string[] }
interface CourseChoice { id: string; code: string; title: string; creditUnits: number | null; programme: { name: string; department: { name: string } } }
interface AcademicSessionOption { id: string; label: string; university: { id: string; name: string; slug: string } }
interface StudentCourseSelectionItem { courseId: string; semesterId: string; academicSessionId: string; course: { id: string; code: string; title: string }; semester: { id: string; code: string; label: string; programmeLevel: { code: string; label: string | null } }; academicSession: { id: string; label: string } }

const emptyUserProfile: UserProfileFields = { username: null, avatarUrl: null, bio: null, githubUrl: null, linkedInUrl: null };
const emptyPreferences: UserPreferences = { resourceKinds: [], learningInterests: [], learningGoals: [] };
const preferenceOptions = {
  resourceKinds: [
    ['TEXTBOOK', 'Textbooks'], ['LECTURE_NOTE', 'Lecture notes'], ['PAST_QUESTION', 'Past questions'], ['SLIDES', 'Slides'],
    ['WORKED_SOLUTION', 'Worked solutions'], ['LAB_MANUAL', 'Lab manuals'], ['PROGRAMMING_EXERCISE', 'Programming exercises'], ['PROJECT', 'Projects'],
  ],
  learningInterests: [
    ['PROGRAMMING', 'Programming'], ['AI', 'Artificial intelligence'], ['ELECTRONICS', 'Electronics'],
    ['TELECOMMUNICATIONS', 'Telecommunications'], ['ROBOTICS', 'Robotics'], ['MATHEMATICS', 'Mathematics'],
  ],
  learningGoals: [
    ['EXAM_PREPARATION', 'Exam preparation'], ['CONCEPT_MASTERY', 'Concept mastery'],
    ['PROJECT_BUILDING', 'Project building'], ['RESEARCH', 'Research'],
  ],
} as const;

const emptyProfile: AcademicProfileInput = {
  universityId: null,
  facultyId: null,
  departmentId: null,
  programmeId: null,
  currentLevelId: null,
  currentSemesterId: null,
};

async function fetchUniversities(): Promise<University[]> {
  return (await apiRequest<University[]>('/universities')).data;
}

async function fetchAcademicProfile(): Promise<AcademicProfile | null> {
  const { data } = await apiRequest<{ academicProfile: AcademicProfile | null }>('/auth/me/academic-profile');
  return data.academicProfile;
}

async function fetchFaculties(universitySlug: string): Promise<Faculty[]> {
  return (await apiRequest<Faculty[]>(`/universities/${universitySlug}/faculties`)).data;
}

async function fetchDepartments(universitySlug: string, facultySlug: string): Promise<Department[]> {
  return (await apiRequest<Department[]>(`/universities/${universitySlug}/faculties/${facultySlug}/departments`)).data;
}

async function fetchDepartmentDetails(universitySlug: string, facultySlug: string, departmentSlug: string): Promise<DepartmentDetails> {
  return (await apiRequest<DepartmentDetails>(`/universities/${universitySlug}/faculties/${facultySlug}/departments/${departmentSlug}`)).data;
}

async function saveAcademicProfile(profile: AcademicProfileInput) {
  await putAuth('/me/academic-profile', profile, 'Could not save your academic profile.');
}

async function putAuth(path: string, body: unknown, fallback: string) {
  try { await apiRequest(`/auth${path}`, { method: 'PUT', body: JSON.stringify(body) }); }
  catch (error) {
    const apiError = error as { message?: string; details?: Array<{ path?: string; message?: string }> };
    const details = Array.isArray(apiError.details) ? apiError.details.map((issue) => `${issue.path || 'Request'}: ${issue.message}`).join('; ') : '';
    throw new Error([apiError.message ?? fallback, details].filter(Boolean).join(' '));
  }
}

async function fetchUserProfile(): Promise<UserProfileFields | null> {
  const { data } = await apiRequest<{ profile: UserProfileFields | null }>('/auth/me/profile');
  return data.profile;
}

async function fetchPreferences(): Promise<UserPreferences | null> {
  const { data } = await apiRequest<{ preferences: UserPreferences | null }>('/auth/me/preferences');
  return data.preferences;
}

function countryLabel(code: string, displayNames: Intl.DisplayNames | null) {
  return displayNames?.of(code) ?? code;
}

export function AcademicOnboarding() {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [profile, setProfile] = useState<AcademicProfileInput>(emptyProfile);
  const [userProfile, setUserProfile] = useState<UserProfileFields>(emptyUserProfile);
  const [preferences, setPreferences] = useState<UserPreferences>(emptyPreferences);
  const [countryCode, setCountryCode] = useState('');
  const [initialized, setInitialized] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(() => searchParams.get('step') === 'courses' ? 3 : searchParams.get('step') === 'academic' ? 2 : 1);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [selectedCourseLabels, setSelectedCourseLabels] = useState<Record<string, { code: string; title: string }>>({});
  const [courseDropdownOpen, setCourseDropdownOpen] = useState(false);
  const [courseSearchText, setCourseSearchText] = useState('');
  const [coursePage, setCoursePage] = useState(1);
  const courseSearchInputRef = useRef<HTMLInputElement>(null);
  const focusCourseSearchAfterSelection = useRef(false);
  const hydratedStudentCourseContext = useRef('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState('');
  const [finishing, setFinishing] = useState(false);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const saveSequence = useRef(0);

  const profileQuery = useQuery({ queryKey: ['academic-profile'], queryFn: fetchAcademicProfile, enabled: Boolean(user) });
  const userProfileQuery = useQuery({ queryKey: ['user-profile'], queryFn: fetchUserProfile, enabled: Boolean(user) });
  const preferencesQuery = useQuery({ queryKey: ['user-preferences'], queryFn: fetchPreferences, enabled: Boolean(user) });
  const studentCoursesQuery = useQuery({ queryKey: ['my-student-courses', user?.id], queryFn: async () => (await apiRequest<StudentCourseSelectionItem[]>('/auth/me/courses')).data, enabled: Boolean(user) });
  const universitiesQuery = useQuery({ queryKey: ['universities', 'onboarding'], queryFn: fetchUniversities, enabled: Boolean(user), staleTime: 5 * 60_000 });
  const universities = universitiesQuery.data ?? [];
  const selectedUniversity = universities.find((university) => university.id === profile.universityId);
  const facultiesQuery = useQuery({
    queryKey: ['onboarding-faculties', selectedUniversity?.slug],
    queryFn: () => fetchFaculties(selectedUniversity!.slug),
    enabled: Boolean(selectedUniversity),
  });
  const faculties = facultiesQuery.data ?? [];
  const selectedFaculty = faculties.find((faculty) => faculty.id === profile.facultyId);
  const departmentsQuery = useQuery({
    queryKey: ['onboarding-departments', selectedUniversity?.slug, selectedFaculty?.slug],
    queryFn: () => fetchDepartments(selectedUniversity!.slug, selectedFaculty!.slug),
    enabled: Boolean(selectedUniversity && selectedFaculty),
  });
  const departments = departmentsQuery.data ?? [];
  const selectedDepartment = departments.find((department) => department.id === profile.departmentId);
  const departmentDetailsQuery = useQuery({
    queryKey: ['onboarding-programmes', selectedUniversity?.slug, selectedFaculty?.slug, selectedDepartment?.slug],
    queryFn: () => fetchDepartmentDetails(selectedUniversity!.slug, selectedFaculty!.slug, selectedDepartment!.slug),
    enabled: Boolean(selectedUniversity && selectedFaculty && selectedDepartment),
  });
  const programmes = departmentDetailsQuery.data?.programmes ?? [];
  const selectedProgramme = programmes.find((programme) => programme.id === profile.programmeId);
  const levels = selectedProgramme?.levels ?? [];
  const selectedLevel = levels.find((level) => level.id === profile.currentLevelId);
  const semesters = selectedLevel?.semesters ?? [];
  const selectedSemester = semesters.find((semester) => semester.id === profile.currentSemesterId);
  const deferredCourseSearch = useDeferredValue(courseSearchText.trim());
  const academicSessionsQuery = useQuery({
    queryKey: ['academic-sessions', selectedUniversity?.slug],
    queryFn: async () => (await apiRequest<AcademicSessionOption[]>(`/academic-sessions${selectedUniversity ? `?university=${encodeURIComponent(selectedUniversity.slug)}` : ''}`)).data,
    enabled: Boolean(user),
  });
  const studentCourseCatalogueQuery = useQuery({
    queryKey: ['student-course-catalogue', selectedUniversity?.slug, deferredCourseSearch, coursePage],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(coursePage), pageSize: '100' });
      if (deferredCourseSearch) params.set('q', deferredCourseSearch);
      if (selectedUniversity) params.set('university', selectedUniversity.slug);
      const response = await apiRequest<CourseChoice[]>(`/courses?${params}`);
      return { courses: response.data, meta: response.meta };
    },
    enabled: Boolean(user),
  });
  const availableAcademicSessions = academicSessionsQuery.data ?? [];
  const selectableCourses = studentCourseCatalogueQuery.data?.courses ?? [];
  const countries = [...new Set(universities.map((university) => university.countryCode))].sort();
  const displayNames = typeof Intl.DisplayNames === 'undefined' ? null : new Intl.DisplayNames(undefined, { type: 'region' });
  const countryOptions: CountryOption[] = countries.map((code) => ({ code, label: countryLabel(code, displayNames) }));
  const countryUniversities = universities.filter((university) => university.countryCode === countryCode);

  useEffect(() => {
    if (!focusCourseSearchAfterSelection.current) return;
    focusCourseSearchAfterSelection.current = false;
    courseSearchInputRef.current?.focus();
  }, [selectedCourseIds]);

  useEffect(() => {
    if (!selectedSemester || studentCoursesQuery.isPending || academicSessionsQuery.isPending) return;
    const contextKey = `${selectedProgramme?.id ?? ''}:${selectedSemester.id}`;
    if (hydratedStudentCourseContext.current === contextKey) return;
    hydratedStudentCourseContext.current = contextKey;
    const previous = (studentCoursesQuery.data ?? []).filter((selection) => selection.semesterId === selectedSemester.id);
    const sessionId = previous[0]?.academicSessionId ?? availableAcademicSessions[0]?.id ?? '';
    setSelectedSessionId(sessionId);
    const selectedForSession = previous.filter((selection) => selection.academicSessionId === sessionId);
    setSelectedCourseIds(selectedForSession.map((selection) => selection.courseId));
    setSelectedCourseLabels(Object.fromEntries(selectedForSession.map((selection) => [selection.courseId, { code: selection.course.code, title: selection.course.title }])));
  }, [selectedProgramme, selectedSemester, studentCoursesQuery.data, studentCoursesQuery.isPending, academicSessionsQuery.isPending, availableAcademicSessions]);

  useEffect(() => {
    if (initialized || profileQuery.isPending || userProfileQuery.isPending || preferencesQuery.isPending
      || profileQuery.isError || userProfileQuery.isError || preferencesQuery.isError) return;
    const saved = profileQuery.data;
    if (saved) {
      setProfile({
        universityId: saved.universityId,
        facultyId: saved.facultyId,
        departmentId: saved.departmentId,
        programmeId: saved.programmeId,
        currentLevelId: saved.currentLevelId,
        currentSemesterId: saved.currentSemesterId,
      });
      setCountryCode(saved.university?.countryCode ?? '');
    }
    setUserProfile(userProfileQuery.data ?? emptyUserProfile);
    setPreferences(preferencesQuery.data ?? emptyPreferences);
    setInitialized(true);
  }, [initialized, preferencesQuery.data, preferencesQuery.isError, preferencesQuery.isPending, profileQuery.data, profileQuery.isError, profileQuery.isPending, userProfileQuery.data, userProfileQuery.isError, userProfileQuery.isPending]);

  function enqueueSave(save: () => Promise<void>, fallback: string): Promise<void> {
    setSaveError('');
    setSaveState('saving');
    const sequence = ++saveSequence.current;
    const task = saveQueue.current.catch(() => undefined).then(save);
    const trackedTask = task.then(() => {
      if (sequence === saveSequence.current) setSaveState('saved');
    }).catch((error: unknown) => {
      if (sequence === saveSequence.current) {
        setSaveState('error');
        setSaveError(error instanceof Error ? error.message : fallback);
      }
      throw error;
    });
    saveQueue.current = trackedTask;
    return trackedTask;
  }

  function persist(next: AcademicProfileInput) {
    setProfile(next);
    void enqueueSave(() => saveAcademicProfile(next), 'Could not save your academic profile.').catch(() => undefined);
  }

  function persistPreferences(next: UserPreferences) {
    void enqueueSave(async () => { await putAuth('/me/preferences', next, 'Could not save your preferences.'); }, 'Could not save your preferences.').catch(() => undefined);
  }

  function normalizedUserProfile(value: UserProfileFields): UserProfileFields {
    const normalize = (fieldValue: string | null) => typeof fieldValue === 'string' && fieldValue.trim() ? fieldValue.trim() : null;
    return {
      username: normalize(value.username)?.toLowerCase() ?? null,
      avatarUrl: normalize(value.avatarUrl),
      bio: normalize(value.bio),
      githubUrl: normalize(value.githubUrl),
      linkedInUrl: normalize(value.linkedInUrl),
    };
  }

  function updateUserProfile(field: keyof UserProfileFields, value: string) {
    setUserProfile((current) => ({ ...current, [field]: value || null }));
  }

  function chooseCountry(code: string) {
    setCountryCode(code);
    if (selectedUniversity && selectedUniversity.countryCode === code) return;
    persist(emptyProfile);
  }

  function chooseUniversity(id: string) {
    const university = universities.find((item) => item.id === id);
    setCountryCode(university?.countryCode ?? countryCode);
    persist({ ...emptyProfile, universityId: id || null });
  }

  function chooseFaculty(id: string) {
    persist({ ...profile, facultyId: id || null, departmentId: null, programmeId: null, currentLevelId: null, currentSemesterId: null });
  }

  function chooseDepartment(id: string) {
    persist({ ...profile, departmentId: id || null, programmeId: null, currentLevelId: null, currentSemesterId: null });
  }

  function chooseProgramme(id: string) {
    persist({ ...profile, programmeId: id || null, currentLevelId: null, currentSemesterId: null });
  }

  function chooseLevel(id: string) {
    persist({ ...profile, currentLevelId: id || null, currentSemesterId: null });
  }

  async function continueStudentCourses() {
    if (!selectedSemester || !selectedSessionId) { setStep(4); return; }
    setSaveError('');
    setFinishing(true);
    try {
      await apiRequest('/auth/me/courses', { method: 'PUT', body: JSON.stringify({ semesterId: selectedSemester.id, academicSessionId: selectedSessionId, courseIds: selectedCourseIds }) });
      await studentCoursesQuery.refetch();
      setStep(4);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save your course selections.');
    } finally { setFinishing(false); }
  }

  function toggleCourseSelection(course: CourseChoice) {
    const alreadySelected = selectedCourseIds.includes(course.id);
    setSelectedCourseIds((current) => alreadySelected ? current.filter((id) => id !== course.id) : [...current, course.id]);
    if (!alreadySelected) {
      focusCourseSearchAfterSelection.current = true;
      setCourseSearchText('');
      setCoursePage(1);
    }
    setSelectedCourseLabels((current) => {
      const next = { ...current };
      if (alreadySelected) delete next[course.id];
      else next[course.id] = { code: course.code, title: course.title };
      return next;
    });
  }

  function removeCourseSelection(courseId: string) {
    setSelectedCourseIds((current) => current.filter((id) => id !== courseId));
    setSelectedCourseLabels((current) => { const next = { ...current }; delete next[courseId]; return next; });
  }

  async function continuePreferences() {
    setSaveError('');
    setFinishing(true);
    try {
      await enqueueSave(async () => { await putAuth('/me/preferences', preferences, 'Could not save your preferences.'); }, 'Could not save your preferences.');
      setStep(5);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save your preferences.');
    } finally {
      setFinishing(false);
    }
  }

  async function finishUserProfile() {
    setSaveError('');
    const username = userProfile.username?.trim().toLowerCase() ?? '';
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      setSaveError('Choose a username with 3–30 letters, numbers, or underscores.');
      setStep(5);
      return;
    }
    setFinishing(true);
    try {
      await enqueueSave(async () => { await putAuth('/me/profile', normalizedUserProfile({ ...userProfile, username }), 'Could not save your profile.'); }, 'Could not save your profile.');
      navigate('/account');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      setFinishing(false);
    }
  }

  function togglePreference(group: keyof UserPreferences, value: string) {
    const selected = preferences[group];
    const next = { ...preferences, [group]: selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value] };
    setPreferences(next);
    persistPreferences(next);
  }

  if (isLoading) return <main className="auth-page"><section className="auth-card"><p className="auth-status" role="status">Loading your profile…</p></section></main>;
  if (!user) return <Navigate to="/login" replace state={{ from: '/onboarding' }} />;
  if (profileQuery.isPending || userProfileQuery.isPending || preferencesQuery.isPending || studentCoursesQuery.isPending || academicSessionsQuery.isPending) return <main className="auth-page"><section className="auth-card"><p className="auth-status" role="status">Loading your profile…</p></section></main>;
  if (profileQuery.isError || userProfileQuery.isError || preferencesQuery.isError) return <main className="auth-page"><section className="auth-card"><p className="auth-error" role="alert">{profileQuery.error?.message ?? userProfileQuery.error?.message ?? preferencesQuery.error?.message}</p><button className="button button-purple auth-submit" type="button" onClick={() => { void profileQuery.refetch(); void userProfileQuery.refetch(); void preferencesQuery.refetch(); }}>Try again</button></section></main>;

  const progress = saveState === 'saving' ? 'Saving progress…' : saveState === 'saved' ? 'Progress saved' : saveState === 'error' ? 'Could not save' : 'Your choices are optional';

  return (
    <div className="site-shell">
      <header className="site-header"><div className="header-inner"><Link className="brand" to="/" aria-label="Engineering Resources Hub home"><img className="brand-logo" src="/engineering-resources-hub-logo.png" alt="Engineering Resources Hub" width="1200" height="380" /></Link></div></header>
      <main className="onboarding-page">
        <section className="onboarding-card" aria-labelledby="onboarding-title">
          <p className="eyebrow">PERSONALIZE YOUR EXPERIENCE</p>
          <h1 id="onboarding-title">Complete your EngHub profile</h1>
          <p className="auth-description">Set up your account after verifying your email. Academic details and learning preferences are optional; a username is required.</p>
          <ol className="onboarding-stepper" aria-label="Onboarding progress">
            <li aria-current={step === 1 ? 'step' : undefined} className={step === 1 ? 'is-current' : 'is-complete'}><span>1</span><div><strong>Your institution</strong><small>Optional</small></div></li>
            <li aria-current={step === 2 ? 'step' : undefined} className={step === 2 ? 'is-current' : step > 2 ? 'is-complete' : ''}><span>2</span><div><strong>Academic progress</strong><small>Optional</small></div></li>
            <li aria-current={step === 3 ? 'step' : undefined} className={step === 3 ? 'is-current' : step > 3 ? 'is-complete' : ''}><span>3</span><div><strong>Your courses</strong><small>Optional</small></div></li>
            <li aria-current={step === 4 ? 'step' : undefined} className={step === 4 ? 'is-current' : step > 4 ? 'is-complete' : ''}><span>4</span><div><strong>Preferences</strong><small>Optional</small></div></li>
            <li aria-current={step === 5 ? 'step' : undefined} className={step === 5 ? 'is-current' : ''}><span>5</span><div><strong>Profile</strong><small>Optional</small></div></li>
          </ol>
          <p className={`onboarding-save onboarding-save-${saveState}`} role="status">{progress}</p>
          {saveError && <p className="auth-error" role="alert">{saveError}</p>}

          {!initialized || universitiesQuery.isPending ? <p className="auth-status" role="status">Loading academic options…</p> : universitiesQuery.isError ? <div className="catalog-message catalog-error" role="alert"><span>{universitiesQuery.error.message}</span><button type="button" onClick={() => void universitiesQuery.refetch()}>Try again</button></div> : step === 1 ? <>
            <div className="onboarding-fields">
              <label>Country <span className="optional-label">(optional)</span><select value={countryCode} onChange={(event) => chooseCountry(event.target.value)}><option value="">Select a country</option>{countryOptions.map((country) => <option key={country.code} value={country.code}>{country.label}</option>)}</select></label>
              <label>University <span className="optional-label">(optional)</span><select value={profile.universityId ?? ''} onChange={(event) => chooseUniversity(event.target.value)} disabled={!countryCode}><option value="">Select a university</option>{countryUniversities.map((university) => <option key={university.id} value={university.id}>{university.name}</option>)}</select></label>
              <label>Faculty <span className="optional-label">(if applicable)</span><select value={profile.facultyId ?? ''} onChange={(event) => chooseFaculty(event.target.value)} disabled={!selectedUniversity || facultiesQuery.isPending}><option value="">Select a faculty</option>{faculties.map((faculty) => <option key={faculty.id} value={faculty.id}>{faculty.name}</option>)}</select></label>
              {facultiesQuery.isError && <p className="auth-error" role="alert">{facultiesQuery.error.message}</p>}
              {selectedUniversity && facultiesQuery.data?.length === 0 && <p className="field-hint">This university has no faculty records yet. You can continue without them.</p>}
              <label>Department <span className="optional-label">(if applicable)</span><select value={profile.departmentId ?? ''} onChange={(event) => chooseDepartment(event.target.value)} disabled={!selectedFaculty || departmentsQuery.isPending}><option value="">Select a department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
              {departmentsQuery.isError && <p className="auth-error" role="alert">{departmentsQuery.error.message}</p>}
              <label>Programme <span className="optional-label">(if applicable)</span><select value={profile.programmeId ?? ''} onChange={(event) => chooseProgramme(event.target.value)} disabled={!selectedDepartment || departmentDetailsQuery.isPending}><option value="">Select a programme</option>{programmes.map((programme) => <option key={programme.id} value={programme.id}>{programme.name}</option>)}</select></label>
              {departmentDetailsQuery.isError && <p className="auth-error" role="alert">{departmentDetailsQuery.error.message}</p>}
            </div>
            <div className="onboarding-actions"><button className="button button-outline" type="button" onClick={() => setStep(2)}>Skip this step</button><button className="button button-purple" type="button" onClick={() => setStep(2)}>Continue</button></div>
          </> : step === 2 ? <>
            {!selectedProgramme && <div className="onboarding-note"><p>Select a programme first to load its academic levels. If it isn’t available, you can skip this step and finish later.</p></div>}
            <div className="onboarding-fields">
              <label>Current level <span className="optional-label">(optional)</span><select value={profile.currentLevelId ?? ''} onChange={(event) => chooseLevel(event.target.value)} disabled={!selectedProgramme || !levels.length}><option value="">Select a level</option>{levels.map((level) => <option key={level.id} value={level.id}>{level.label ?? `${level.code} Level`}</option>)}</select></label>
              {selectedProgramme && levels.length === 0 && <p className="field-hint">No level options are available for this programme yet. You can finish without them.</p>}
              <label>Current semester <span className="optional-label">(optional)</span><select value={profile.currentSemesterId ?? ''} onChange={(event) => persist({ ...profile, currentSemesterId: event.target.value || null })} disabled={!selectedLevel || !semesters.length}><option value="">Select a semester</option>{semesters.map((semester) => <option key={semester.id} value={semester.id}>{semester.label}</option>)}</select></label>
            </div>
            <div className="onboarding-actions"><button className="button button-outline" type="button" onClick={() => setStep(1)}>Back</button><button className="button button-outline" type="button" onClick={() => setStep(3)}>Skip this step</button><button className="button button-purple" type="button" onClick={() => setStep(3)}>Continue</button></div>
          </> : step === 3 ? <>
            <p className="onboarding-step-intro">Select the courses you’re taking this semester. Search includes every course in the catalogue, so you can add carryovers and electives from other departments.</p>
            {studentCoursesQuery.isError && <div className="catalog-message catalog-error" role="alert"><span>{studentCoursesQuery.error.message}</span><button type="button" onClick={() => void studentCoursesQuery.refetch()}>Try again</button></div>}
            {!selectedProgramme || !selectedLevel || !selectedSemester ? <div className="onboarding-note"><p>Add a programme, level, and semester in Academic progress to choose courses. You can also skip this step and add them later.</p></div> : <>
              <div className="onboarding-fields"><label>Academic session<select value={selectedSessionId} onChange={(event) => { setSelectedSessionId(event.target.value); const existing = studentCoursesQuery.data ?? []; const selections = existing.filter((selection) => selection.academicSessionId === event.target.value && selection.semesterId === selectedSemester.id); setSelectedCourseIds(selections.map((selection) => selection.courseId)); setSelectedCourseLabels(Object.fromEntries(selections.map((selection) => [selection.courseId, { code: selection.course.code, title: selection.course.title }]))); }}><option value="">Select a session</option>{availableAcademicSessions.map((session) => <option key={session.id} value={session.id}>{session.label} · {session.university.name}</option>)}</select></label></div>
              {academicSessionsQuery.isError && <div className="catalog-message catalog-error" role="alert"><span>{academicSessionsQuery.error.message}</span><button type="button" onClick={() => void academicSessionsQuery.refetch()}>Try again</button></div>}
              <section className="course-picker" aria-label="Select courses you are taking">
                <div className="course-picker-heading"><h2>Courses you’re taking</h2><span>{selectedCourseIds.length} selected</span></div>
                {selectedCourseIds.length > 0 && <div className="course-picker-selected" aria-label="Selected courses">{selectedCourseIds.map((id) => { const course = selectedCourseLabels[id]; return course ? <span className="course-picker-chip" key={id}>{course.code}<button type="button" aria-label={`Remove ${course.code} ${course.title}`} onClick={() => removeCourseSelection(id)}>×</button></span> : null; })}</div>}
                <div className="course-picker-dropdown" onKeyDown={(event) => { if (event.key === 'Escape') setCourseDropdownOpen(false); }}>
                  <button className="course-picker-trigger" type="button" aria-expanded={courseDropdownOpen} aria-controls="course-picker-menu" onClick={() => setCourseDropdownOpen((open) => !open)}><span>{courseDropdownOpen ? 'Search and select courses' : 'Choose courses'}</span><span aria-hidden="true">{courseDropdownOpen ? '⌃' : '⌄'}</span></button>
                  {courseDropdownOpen && <div className="course-picker-menu" id="course-picker-menu">
                    <label className="course-picker-search">Search all courses<input ref={courseSearchInputRef} type="search" autoFocus value={courseSearchText} onChange={(event) => { setCourseSearchText(event.target.value); setCoursePage(1); }} placeholder="Course code, title, or department" /></label>
                    {studentCourseCatalogueQuery.isPending && <p className="course-picker-message" role="status">Searching the course catalogue…</p>}
                    {studentCourseCatalogueQuery.isError && <div className="course-picker-message course-picker-error" role="alert"><span>{studentCourseCatalogueQuery.error.message}</span><button type="button" onClick={() => void studentCourseCatalogueQuery.refetch()}>Try again</button></div>}
                    {studentCourseCatalogueQuery.isSuccess && <>
                      <fieldset className="course-picker-results"><legend className="sr-only">Available courses</legend>{selectableCourses.map((course) => <label className="course-picker-option" key={course.id}><input type="checkbox" checked={selectedCourseIds.includes(course.id)} onChange={() => toggleCourseSelection(course)} /><span><strong>{course.code}</strong><span>{course.title}</span><small>{course.programme.department.name}</small></span></label>)}{selectableCourses.length === 0 && <p className="course-picker-message">No courses match that search.</p>}</fieldset>
                      {studentCourseCatalogueQuery.data.meta && studentCourseCatalogueQuery.data.meta.totalPages > 1 && <div className="course-picker-pagination"><span>{studentCourseCatalogueQuery.data.meta.total} results · page {coursePage} of {studentCourseCatalogueQuery.data.meta.totalPages}</span><div><button type="button" disabled={coursePage <= 1} onClick={() => setCoursePage((page) => page - 1)}>Previous</button><button type="button" disabled={coursePage >= studentCourseCatalogueQuery.data.meta!.totalPages} onClick={() => setCoursePage((page) => page + 1)}>Next</button></div></div>}
                    </>}
                  </div>}
                </div>
              </section>
            </>}
            <div className="onboarding-actions"><button className="button button-outline" type="button" onClick={() => setStep(2)}>Back</button><button className="button button-outline" type="button" onClick={() => setStep(4)}>Skip this step</button><button className="button button-purple" type="button" onClick={() => void continueStudentCourses()} disabled={finishing || studentCoursesQuery.isError || academicSessionsQuery.isError || studentCourseCatalogueQuery.isPending || (Boolean(selectedSemester) && !selectedSessionId)}>{finishing ? 'Saving…' : 'Save and continue'}</button></div>
          </> : step === 4 ? <>
            <p className="onboarding-step-intro">Choose topics and materials you care about. These choices are optional and can be changed later.</p>
            <div className="preference-groups">
              {(Object.keys(preferenceOptions) as Array<keyof UserPreferences>).map((group) => <fieldset className="preference-group" key={group}>
                <legend>{group === 'resourceKinds' ? 'Preferred resource types' : group === 'learningInterests' ? 'Learning interests' : 'Learning goals'}</legend>
                <div className="preference-options">{preferenceOptions[group].map(([value, label]) => <label className="preference-option" key={value}><input type="checkbox" checked={preferences[group].includes(value)} onChange={() => togglePreference(group, value)} /><span>{label}</span></label>)}</div>
              </fieldset>)}
            </div>
            <div className="onboarding-actions"><button className="button button-outline" type="button" onClick={() => setStep(3)}>Back</button><button className="button button-outline" type="button" onClick={() => void continuePreferences()} disabled={finishing}>{finishing ? 'Saving…' : 'Skip this step'}</button><button className="button button-purple" type="button" onClick={() => void continuePreferences()} disabled={finishing}>{finishing ? 'Saving…' : 'Continue'}</button></div>
          </> : <>
            <p className="onboarding-step-intro">Choose a username to finish creating your account. Social links and avatar are optional.</p>
            <div className="onboarding-fields">
              <label>Username <span className="required-label">(required)</span><input value={userProfile.username ?? ''} minLength={3} maxLength={30} pattern="[A-Za-z0-9_]{3,30}" autoComplete="username" required onChange={(event) => updateUserProfile('username', event.target.value)} placeholder="your_username" /><small>3–30 letters, numbers, or underscores</small></label>
              <label>Avatar image URL <span className="optional-label">(optional)</span><input type="url" value={userProfile.avatarUrl ?? ''} onChange={(event) => updateUserProfile('avatarUrl', event.target.value)} placeholder="https://…" /></label>
              <label className="onboarding-bio-field">Short bio <span className="optional-label">(optional)</span><textarea value={userProfile.bio ?? ''} maxLength={280} onChange={(event) => updateUserProfile('bio', event.target.value)} rows={4} placeholder="A little about what you’re learning" /><small>{(userProfile.bio ?? '').length}/280</small></label>
              <label>GitHub profile URL <span className="optional-label">(optional)</span><input type="url" value={userProfile.githubUrl ?? ''} onChange={(event) => updateUserProfile('githubUrl', event.target.value)} placeholder="https://github.com/username" /></label>
              <label>LinkedIn profile URL <span className="optional-label">(optional)</span><input type="url" value={userProfile.linkedInUrl ?? ''} onChange={(event) => updateUserProfile('linkedInUrl', event.target.value)} placeholder="https://www.linkedin.com/in/username" /></label>
            </div>
            <div className="onboarding-actions"><button className="button button-outline" type="button" onClick={() => setStep(4)}>Back</button><button className="button button-purple" type="button" onClick={() => void finishUserProfile()} disabled={finishing}>{finishing ? 'Saving…' : 'Save and finish'}</button></div>
          </>}
          <p className="onboarding-privacy">Your academic profile is optional. Public resource browsing does not require onboarding.</p>
        </section>
      </main>
      <footer className="account-footer">© {new Date().getFullYear()} EngHub · Open knowledge for engineering</footer>
    </div>
  );
}
