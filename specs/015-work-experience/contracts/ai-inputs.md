# Contract: AI inputs and outputs touched by 015

## Profile Analysis (`/api/student/profile-analysis`)

- Readiness = skills ≥ `min_skills` and (projects + experience entries) ≥ `min_projects` (1), the same rule on GET
  state, start/claim/hidden and refinements. The state gains `experiences_count`. `limits` unchanged.
- Guided steps write nothing: the client copies the wording and opens the editor (research R10).
- Model request: `student_data.profile.experience` = list of `{role, organisation, kind, period, description}`,
  **only when non-empty** (fingerprint of a profile without experience is unchanged).
- Response schema: `text_path` accepts `/student_data/profile/experience/<i>/description`; manual editor `path`
  accepts `/student_data/profile/experience` and `/student_data/profile/experience/<i>`; card `section` gains
  `"experience"`. Indices are canonical-order indices.
- `ImprovementOut.section` gains `"experience"`. `POST /refinements` accepts steps whose `text_path` targets an
  experience description.

## Career recommendations (013)

- Records gain `{source_id, kind: "experience", role, organisation, kind_label, period, description}` after projects,
  only for existing entries. Citable fields: `role`, `description`; `done` and `related` may cite them.
- Response evidence `source` may be `"experience"` (`EvidenceSource` in `src/career/schemas.py`); its display label is
  `"<role>, <organisation>"` built from masked values.
- `profile_fp` of a profile without experience is unchanged.

## Match reasons (010 only; 011 shows employers no AI reason and is unchanged)

- Student records gain `{source_id, kind: "experience", role, organisation, period, description}` after projects.
  Citable fields: `role`, `description`.
- Staleness unchanged: profile saves bump `profile_version`.
