# Umuganda Digital Platform

## Investment Proposal for a National Design and District Pilot

**Submitted to:** [Donor / financing partner — TBC]
**Submitted by:** Ministry of Local Government (MINALOC), Republic of Rwanda
**Implementing partners:** [TBC — district governments, RISA, NIDA, Irembo]
**Version:** 0.1 — Draft for internal review
**Date:** 10 December 2026
**Duration:** 36 months
**Indicative budget:** USD 4.2 million (range 3.8–4.6m)
**Classification:** Not for circulation until clearance by MINALOC Legal Affairs

---

## How to read this document

Two conventions apply throughout.

**Evidence grades.** Every substantive claim about what works carries a grade:

| Grade | Meaning | Weight in this proposal |
|---|---|---|
| **E1** | Validated in Rwanda, on a service-delivery problem comparable to Umuganda | Drives design decisions |
| **E2** | Implemented and evaluated in a comparable low-resource or public-sector setting, but a different problem type | Informs design, does not settle it |
| **E3** | Design principle from literature or standards; not context-tested | Shapes requirements, not targets |
| **E4** | Assumption. Not yet evidenced. Must be tested in Phase 0 | Explicitly at risk |

The predecessor draft of this proposal treated E2 and E3 findings as if they were E1. That is the single largest credibility risk in a document of this kind, and this version is built to avoid it.

**Placeholders.** Unverified figures appear as **[TBC: description — owner]**. A donor will read an honest placeholder as competence and a confident guess as a warning sign. Annex A lists every placeholder, its owner, and the date by which it must be closed before submission.

---

## Contents

1. Executive summary
2. The problem and the baseline
3. Evidence base and what it does and does not support
4. Theory of change
5. Results framework
6. Solution architecture
7. Data governance, privacy and security
8. Institutional arrangements
9. Implementation plan and phase gates
10. Costs and financing
11. Risks
12. Monitoring, evaluation and learning
13. Inclusion and safeguards
14. Sustainability and exit
15. Decision requested
- Annex A — Assumptions and placeholder register
- Annex B — Channel capability matrix
- Annex C — Core data model
- Annex D — Attestation integrity rules
- Annex E — Logframe summary
- Annex F — Cost model worksheets
- Annex G — References and citation notes

---

# 1. Executive summary

Umuganda is Rwanda's monthly community work programme and one of the few state institutions that reaches every village in the country on a fixed schedule. It generates, every month, a national dataset: who turned up, what was built, what was repaired, what remains undone. That dataset is currently captured on paper at village level, re-entered at sector level, aggregated by hand at district level, and reported upward with latency measured in weeks and fidelity that nobody can verify.

This proposal asks for **USD 4.2 million over 36 months** to replace that chain with a governed digital system: a **USSD channel** for any participant with a basic handset, an **Android application** for village officials and trained facilitators, a **web console** for district and ministry administration, and an **integration layer** that binds attendance records to the national residency and identity registers rather than duplicating them.

Three design choices distinguish this from a generic "digitise the register" project, and each answers a specific weakness that sinks comparable efforts:

**Residency, not identity, is the key.** Attendance is owed to a village, not to a person in the abstract. The system binds each participant to a household and village roster, with the national ID carried as an attribute. A valid national ID tells you nothing about which umudugudu a citizen owes work to — a mistake that would produce a system that is accurate about people and wrong about places.

**Attendance is attested, not asserted.** A self-declaration is worth little in a system that distributes recognition, sanctions and budget. The design uses a graded attestation ladder — self-declaration, peer attestation, official attestation, work-output reporting, and randomised spot audit — and reports **attestation coverage** as a first-class integrity metric. Without this, the platform would industrialise unreliable data.

**Governance is a phase gate, not a paragraph.** No phase advances until its governance, legal and data-protection preconditions are met and independently confirmed. The programme is explicitly designed to stop if the state cannot yet govern what it is being asked to operate.

The pilot targets **three districts** selected against published criteria, over **12 months**, reaching an estimated 150,000–250,000 participants **[TBC: participant base — MINALOC Planning]**. Scale-up is conditional on a pre-specified evaluation, not on the pilot simply having run.

**What this proposal deliberately does not claim.** It does not claim that USSD is the right channel for Umuganda because USSD worked for an enterprise directory or a telehealth service. It does not claim a benefit figure before a baseline exists. It does not claim a return on investment computed from borrowed elasticities. Section 3 states exactly what the evidence supports, and Section 12 explains how the pilot will produce the missing evidence rather than assume it.

---

# 2. The problem and the baseline

## 2.1 What Umuganda is, and why its records matter

Umuganda is a monthly, legally mandated community work programme organised through the village (*umudugudu*) administrative structure and coordinated upward through cell, sector, district and MINALOC. It is simultaneously a service-delivery mechanism, a social-cohesion institution, and an instrument of local accountability. Participation is expected of able-bodied adults within a defined age range, subject to exemptions.

Because it is mandatory, its records are not neutral. They determine recognition, they can support sanctions, they feed district planning, and they are used to demonstrate performance upward. Any system that records attendance is therefore a system that allocates advantage — and will be attacked by people who benefit from misreporting.

**The governing legal instrument is [TBC: cite the law and article establishing Umuganda — MINALOC Legal Affairs].** No design decision in this proposal should be treated as settled until that instrument has been read against it, in particular on whether a digital record is admissible as the official record and who is authorised to attest it.

## 2.2 Current-state failure modes

The problems this proposal addresses are structural, not cosmetic:

1. **Dual entry.** Attendance is captured on paper at village level and re-keyed at sector level. Every re-keying is an opportunity for loss, delay and silent alteration.
2. **Unverifiable attendance.** A name on a sheet proves that a name was written on a sheet. There is no independent signal of presence.
3. **Latency.** District and national aggregates arrive weeks after the event, which makes the data useless for operational decisions and only weakly useful for planning.
4. **Weak output linkage.** Work completed (a road repaired, a terrace built) is recorded separately from, or not at all alongside, who did it. The programme cannot demonstrate what participation produced.
5. **No audit trail.** There is no reliable way to answer "who changed this record, when, and on what authority."
6. **Exclusion invisibility.** Participants who cannot read, cannot attend, or are exempt are invisible in the data, so inequity in the programme is not measurable.

## 2.3 What we do not yet know

A credible proposal states its ignorance. Phase 0 exists to close these gaps, and the programme is designed so that failing to close them stops the build rather than proceeding on assumption:

- The enrolled participation base and its distribution by district, age, sex and disability status. **[TBC]**
- The current cost per record: paper, printing, transport, re-keying labour, and supervisory time. **[TBC]**
- The true error, loss and alteration rate of the paper chain. **[TBC]**
- Mobile penetration and SIM registration among the actual participant population, not the general population. **[TBC]**
- The legal status of a digital attendance record, and the authority to attest. **[TBC]**
- Existing registers that already hold the residency data we would otherwise duplicate. **[TBC]**

---

# 3. Evidence base and what it does and does not support

This section is deliberately conservative. It exists so that a reviewer cannot catch the proposal overstating its foundations.

## 3.1 What the evidence supports

**Channel duality is a reasonable default (E2/E3).** A dual USSD-and-Android deployment of a searchable enterprise directory to 1,014 households found USSD preferred by both feature-phone and smartphone owners, while noting that USSD's capability is bounded by the protocol and Android permits richer interaction. This supports a dual-channel architecture in general terms. It does **not** establish that USSD is adequate for attendance attestation, which is a different problem class: the cited study concerns information retrieval, where a wrong answer costs a search; Umuganda concerns a record that allocates sanctions, where a wrong answer costs legitimacy.

**USSD can be made usable (E2).** A user-centred USSD wallet with simple navigation and local-language support reported 80% task completion and high satisfaction. A USSD health pilot with community health worker intermediation reported 78% retention at three months and 85% satisfaction among elderly users. Both are E2: they demonstrate that careful USSD design can work for low-literacy users, and that intermediation materially improves retention. They do not transfer a completion rate to a different transaction type.

**Privacy is a precondition for trust (E1-adjacent, Rwanda-specific).** Rwandan research found that citizens are concerned about privacy in e-government and that some refuse to supply personal information as a result, and that existing privacy practices in Rwandan e-government were of questionable efficacy. This is the strongest Rwanda-specific evidence in the document and it is treated here as a design constraint, not a citation: privacy controls are specified in Section 7, costed in Section 10, and gated in Section 9.

**Service quality and digital maturity explain delivery outcomes (E1, single district).** A Muhanga District study reported positive, significant associations between online service delivery, data security management, interactive participation and system interoperability, and public service delivery. This is the only Rwanda-specific, service-delivery-specific quantitative evidence available. It supports the *direction* of the design — that security management and interoperability are not overheads. The reported explanatory power is unusually high for perceptual survey data and the underlying model has not been independently replicated; it is therefore used to justify emphasis, not to forecast benefit.

**Adoption failure is the modal outcome (E1).** A Rwandan document-tracking system was found fully installed in only three of 39 sampled public institutions, with poor planning, absent awareness programmes, and no utilisation monitoring as the principal causes. A 2017 survey found very low public awareness of Irembo. Together these are the most decision-relevant evidence in the document: they predict that this platform will be built and not used unless awareness, training and utilisation monitoring are funded as core components. They are budgeted accordingly.

## 3.2 What the evidence does not support

The following claims appeared in the predecessor draft and are **removed** here:

- That a specific percentage improvement in authentication speed or network resilience will transfer to Umuganda. Those figures come from a single study of a different system, and the arithmetic in the source does not reconcile (see Annex G).
- That a per-month telehealth operating cost is a valid benchmark for a national attendance platform.
- That a district-level survey's explanatory power can be used to forecast Umuganda outcomes.
- That a 2017 awareness figure describes the 2026 population.

## 3.3 Design principles derived

1. Design for the least capable legitimate user first; treat the smartphone experience as an enhancement.
2. Intermediate by default: assume a share of participants will never self-serve, and staff and cost for that share.
3. Make integrity visible: if the system cannot show how a record was attested, it should not display the record as fact.
4. Do not duplicate registers that already exist; bind to them.
5. Every phase must be able to fail safely and be stopped.

---

# 4. Theory of change

## 4.1 Narrative

**If** attendance and work outputs are captured at the point of occurrence on channels that the actual participant population can use, **and if** every record carries an auditable attestation of how it was verified, **and if** the resulting data flows into district planning and national reporting without re-keying, **and if** participants and officials trust that the data will not be misused, **then** districts will hold timely, defensible participation data, MINALOC will be able to report and plan on evidence rather than estimates, and the programme's contribution will become visible and contestable.

**Because** participation is mandated and records allocate advantage, the binding constraint is not technology but the state's capacity to govern the data: legal authority to record digitally, an attestation model that resists capture, privacy protection that participants believe in, and a support system that keeps the platform running after the grant ends.

## 4.2 Critical assumptions in the causal chain

| # | Assumption | If false | Tested by |
|---|---|---|---|
| A1 | A digital record can be made the official record without new primary legislation | Scope falls back to a parallel administrative dataset, weakening the value case | Phase 0 legal review |
| A2 | The participant population has sufficient SIM and handset coverage for USSD, with intermediation covering the remainder | Channel mix shifts toward agent-assisted capture, raising cost per record | Phase 0 survey |
| A3 | Village officials will attest honestly when attestation is auditable | Attestation coverage rises while integrity falls; spot audit must be empowered | Pilot audit arm |
| A4 | Existing registers (residency, identity) can be accessed under a lawful sharing instrument | Duplicate roster creation, higher cost, weaker single-source-of-truth claim | Phase 0 interoperability assessment |
| A5 | Recurrent costs can be carried in the government budget after the grant | Platform decays after exit; sustainability case fails | Phase 0 financing agreement |

## 4.3 What would falsify this proposal

The programme should be judged to have failed — and should say so — if, at endline: attestation coverage is high but independently audited accuracy is low; participation data improves while measured exclusion of the poorest rises; or the platform is used in the pilot districts but not adopted by the districts that follow. Each of these is an explicit indicator in Section 12, not an afterthought.

---

# 5. Results framework

Full logframe in Annex E and as machine-readable `logframe.csv`. Summary:

**Impact.** District and national decisions on community work are informed by timely, defensible participation data.

**Outcome 1.** Participation and work-output records are captured digitally at the point of occurrence in target districts, with attested integrity.
**Outcome 2.** MINALOC and district administrations use the data in routine planning and reporting cycles.
**Outcome 3.** The platform is governed, funded and operated as a government service, with privacy protections that participants trust.

**Outputs** (abbreviated): legal and governance instruments in place; DPIA completed and published in summary; residency-bound roster operational; USSD channel live; Android application live for officials and facilitators; attestation and audit capability live; interoperability interfaces to residency/identity registers; training and awareness delivered with measured reach; helpdesk and tiered support operational; independent baseline and endline evaluation; institutional handover package.

Every indicator carries a baseline established in Phase 0 or an explicit statement that no baseline exists. No target is set against an unmeasured baseline.

---

# 6. Solution architecture

## 6.1 Design constraints

- **C1.** The system must work for a participant with a basic handset and no data plan.
- **C2.** The system must produce a record that survives audit and dispute.
- **C3.** The system must not create a second identity register.
- **C4.** The system must degrade gracefully to paper and reconcile later.
- **C5.** The system must be operable by district staff without specialist engineers.

## 6.2 Channel model

Four channels, each with a defined job. The full capability matrix is Annex B; the governing rule is that **no capability is assigned to a channel that cannot carry it.**

| Channel | Primary user | What it does | What it must not do |
|---|---|---|---|
| **USSD** (short code, session-based) | Participants | Declare attendance at the village session; confirm identity via registered MSISDN and PIN; receive a confirmation reference | Verify identity to a high assurance level; operate offline; carry biometrics |
| **Android application** | Village officials, trained facilitators | Roster management, official attestation, work-output capture, offline capture with deferred sync, photo evidence | Replace national identity verification |
| **Web console** | Sector, district, MINALOC | Aggregation, dashboards, exception handling, audit review, export | Direct editing of attested records without an audit event |
| **Agent-assisted** | Participants who cannot or will not self-serve | Facilitator captures on the participant's behalf with an explicit assisted-capture flag | Masquerade as self-service in reporting |

The predecessor draft listed "offline mode" as a platform-wide feature. That was incoherent: USSD is session-based and network-dependent by construction. Offline capability belongs to the Android and agent-assisted channels, and the USSD channel's honest failure mode is a busy signal, which the design must surface rather than hide.

## 6.3 Identity and residency model

The binding question is **"which village does this person owe work to?"**, not **"who is this person in the abstract?"**

- The **roster** is the primary entity: household → village (*umudugudu*) → cell → sector → district.
- Each participant is bound to a household and village, with an effective date, so that migration and household change are representable rather than destructive.
- The **national ID** is an attribute of the person, resolved against NIDA where lawful, not the key. This avoids the failure mode where a citizen with a valid ID is invisible because their village record does not exist, and the reverse.
- Duplicate and conflicting records are resolved through an explicit **disambiguation queue** with named ownership at sector level, not by silent overwrite.

Data model in Annex C.

## 6.4 Attendance and attestation model

Every attendance record carries an **attestation level**. The record is never displayed without it.

| Level | Method | Evidence produced | Weight |
|---|---|---|---|
| A0 | Self-declaration via USSD | MSISDN + PIN + timestamp | Low |
| A1 | Peer attestation | Two co-present participants confirm | Medium |
| A2 | Official attestation | Village official marks present on roster | Medium-high |
| A3 | Work-output linkage | Participant assigned to a task with recorded output | High |
| A4 | Spot audit | Independent sample verification post-event | Audit signal |

**Integrity is reported as a distribution, not a total.** A district reporting 40,000 participants at A0 and a district reporting 25,000 at A2 are not comparable, and the dashboard must say so. The primary integrity indicator is **attestation coverage**: the share of records at A2 or above, validated against the A4 audit sample. Rules in Annex D.

This is the section the predecessor draft lacked entirely, and it is the one a reviewer will test hardest: without attestation, the platform produces precise-looking numbers of unknown validity, which is worse than paper because it invites confident misuse.

## 6.5 Authentication and assurance

The predecessor draft described "three-factor: SIM verification, PIN, and a cryptographically bound JWT." A session token is not an authentication factor. Corrected model:

**USSD (low assurance, appropriate for A0 declaration):**
- Possession: the registered MSISDN.
- Knowledge: a PIN.
- Device/session binding: short-lived signed session token with server-side replay protection.
- Known weakness: USSD and SS7 signalling are interceptable; SIM swap is a live threat. USSD is therefore capped at A0 and must never be used to authorise a change of roster, a payment, or an identity attribute.

**Android (medium assurance, appropriate for A1–A3):**
- Device binding with revocation, PIN or biometric unlock at device level, server-side attestation where the platform supports it.
- Offline operation with signed local records that are verified on sync; conflicts surfaced, never auto-resolved silently.

**Web console (high assurance):**
- Named accounts, role-based access control, mandatory MFA for administrative functions, full audit logging.

Assurance levels are mapped to operations in Annex B. The rule: **an operation's required assurance must not exceed the channel's ceiling.**

## 6.6 Offline-first and synchronisation

Android and agent-assisted capture must function without connectivity, because village sessions occur in places and at times where coverage is unreliable.

- Records are written locally with a monotonically increasing sequence number, a device identifier, and a content hash.
- On sync, the server validates sequence continuity and hash integrity; gaps and conflicts are queued for human resolution.
- The UI must show connection state explicitly and must never imply that an unsynced record is filed.
- A sync summary is shown to the official after each successful reconciliation.

## 6.7 Interoperability

The platform must not become the newest silo. Required interfaces:

| Interface | Purpose | Instrument | Status |
|---|---|---|---|
| NIDA | Resolve national ID to person attributes | Data sharing agreement + statutory basis | **[TBC]** |
| Residency/village registers | Bind household to village | **[TBC: identify owning system]** | **[TBC]** |
| Irembo | Citizen-facing service integration and notifications | Integration agreement | **[TBC]** |
| District financial/planning systems | Feed planning and budget cycles | **[TBC]** | **[TBC]** |
| National statistics (NISR) | Aggregate reporting | Aggregation-only feed | **[TBC]** |

Technical standards: open API contracts published as part of the procurement package, versioned, with deprecation policy. **No proprietary data format may be a condition of contract.** Data portability and exit assistance are mandatory procurement clauses (Section 8.4).

## 6.8 Non-functional requirements

Availability 99.5% during the monthly session window; session-window load tested to 3× expected peak; USSD response under 2 seconds at the 95th percentile; audit log immutability; encryption in transit and at rest; full data residency within Rwanda; recovery point objective 15 minutes, recovery time objective 4 hours.

## 6.9 What the design deliberately excludes

A reference build should record the attractive options it rejected, because each will be proposed again during procurement. These are exclusions, not omissions: they are enforced by the build and by the tests, not only by this paragraph.

| Excluded pattern | Why it is attractive | Why it is excluded |
|---|---|---|
| **Automatic absence fines** (for example RWF 5,000 per missed session) and a payment ledger | It appears to make attendance enforceable and gives the platform a visible sanction | Section 13 commits to **no punitive automation**: the platform produces evidence, and the legally defined process decides. Coupling a fine to a capture tool puts a sanction inside the measurement instrument, makes the officer who records attendance the officer who imposes a penalty, and freezes a fine amount and its legal basis — both still **[TBC: legal basis and amount — MINALOC/Legal]** — into software. A *human-proposed, separately approved* absence record is not excluded (see below); a charge derived from a missing scan, and a payment ledger, are. |
| **Villager leaderboards and attendance forecasts** built from a handful of sessions | They are engaging, easy to render, and look like analytics | They rank named people on a small, non-random sample, which is noise presented as judgement; a forecast without a denominator or interval invites false confidence in a number the evidence cannot support (§3.2). Both conflict with purpose limitation (§7.2) and with reporting integrity as a distribution rather than a score. |
| **Self-service QR or GPS check-in** for participants | It looks modern, reduces officer workload, and produces a tidy timestamp | A self-assertion is **A0 at best** (Annex B), and a scan or a coordinate proves that a device was near a place, not that a person attended. It also silently upgrades the apparent assurance of the record while lowering the real one. A0 through USSD with an agent is the honest channel; anything above A0 must carry evidence written by an accountable officer under §6.4. |
| **Client-side role login with credentials in the application bundle** | It is the fastest way to demonstrate three roles | The browser is not a trust boundary. A role check in JavaScript can be bypassed, and a bundled password is a published password. Named officers, server-issued sessions, role permissions and village scoping are authentication requirements (§6.5, §7.3), not UI conveniences. |
| **Third-party CDN chart/map libraries, and `localStorage` as the record store** | Both shorten the build and work well on a good connection | A CDN request from a district device discloses the operator's address and behaviour to a foreign third party, and fails exactly when the network fails (C1, C4, §6.6, §6.8). `localStorage` has no transaction, no durability guarantee and no authority; offline records must be queued transactionally with a hash and a server-verified sequence. |

Each exclusion is enforced in the reference build wherever it can be: the schema has no payments or ledger table; an attendance record cannot be stored without an attestation level, and coverage counts only A2 and above; every sync requires a live named-officer session issued by the server; and the client bundle contains no CDN or third-party runtime request — the first three are asserted by the contract tests, the last by inspection, and that difference is stated rather than blurred.

**What is recorded, and what is not.** The reference build does keep an *absence-review* record, because "no penalty was imposed" is itself something a programme must be able to prove. It works the opposite way to an automated charge:

- Nothing is generated from a missing scan. An officer closes a session, reviews each unrecorded, non-exempt participant, and must explicitly confirm that the person did not attend **and** that no approved excuse was recorded.
- The officer proposes a reason and an amount within a statutory ceiling (RWF 500–5,000 **[TBC: statutory ceiling and procedure — MINALOC/Legal]**). That is a proposal, not a charge.
- A **different** officer approves or waives it. The proposer is refused by the server. A waiver requires a written reason. The same absence cannot be fined twice.
- Every proposal and decision is a governance act in an append-only trail. There is no payment, receipt, balance or debt tracking anywhere in the schema; collecting a fine, if the law requires it, remains a separate financial process.

This keeps the separation the exclusion is protecting — the officer who measures attendance is not the officer who imposes a sanction, and the software records a human decision instead of manufacturing one.

---

# 7. Data governance, privacy and security

## 7.1 Legal basis

Processing rests on the statutory basis for Umuganda itself **[TBC: cite]** and must be assessed against **Law No. 058/2021 on the protection of personal data and privacy** and the supervisory role of the **National Cyber Security Authority (NCSA)**.

Minimum obligations to satisfy before any personal data is processed:

- Lawful basis documented per data category, not per system.
- **Data Protection Impact Assessment completed and approved before the pilot**, with a summary published.
- A designated data protection officer for the platform with a named deputy.
- Registration and notification obligations to NCSA confirmed by counsel.
- Records of processing activities maintained.

## 7.2 Data protection by design

- **Minimisation.** Store attendance facts and attestation metadata. Do not store biometrics. Do not store photographs of participants; photograph *work outputs* only, with faces out of frame by default.
- **Purpose limitation.** Attendance data may be used for programme administration, planning and reporting. It may **not** be repurposed for enforcement outside the legally defined process, and this restriction must be technically enforced through access policy, not merely stated in a policy document.
- **Retention.** Raw attendance records retained for **[TBC: period — Legal]**, then aggregated; personal identifiers purged on schedule with evidence of purge.
- **Access.** Role-based, least privilege, with periodic access review. Village officials see their village; sector officers see their sector; nobody sees the national roster by default.
- **Transparency.** A plain-language notice in Kinyarwanda, English, French and Swahili explaining what is collected, why, who can see it, and how to complain.

## 7.3 Threat model

| Threat | Actor | Mitigation |
|---|---|---|
| Attendance inflation | Village officials under performance pressure | A4 spot audit, statistical anomaly detection, separation of capture and attestation duties |
| Presence spoofing | Participants declaring remotely | MSISDN binding to roster, session-time window, A1 peer attestation |
| SIM swap against USSD | Organised fraud | USSD capped at A0; no privilege-changing operations over USSD; anomaly alerts on MSISDN change |
| Insider data sale | Staff with console access | Least privilege, access logging, export watermarking, quarterly access review |
| Coercive use of records | Political or administrative actors | Purpose-limitation enforcement, independent oversight of access requests, published access statistics |
| Platform capture by vendor | Supplier | Open standards, portability clauses, escrow, exit assistance |

## 7.4 Single source of truth

Rwanda's own administrative data should not be duplicated. The platform holds **attendance facts**, which are genuinely new, and **references** to residency and identity, which are not. Where a conflict arises between the platform's roster and the authoritative register, the authoritative register wins and the discrepancy is logged.

## 7.5 Auditability

Every create, read of sensitive fields, update and export is logged with actor, timestamp, purpose code and source channel. Audit logs are append-only, retained longer than the records they describe, and available to internal audit and to the independent evaluator under agreement.

---

# 8. Institutional arrangements

## 8.1 Ownership and accountability

**MINALOC is the owning institution and accountable budget holder.** The platform is a government service, not a project.

| Role | Institution | Accountability |
|---|---|---|
| Policy owner and accounting officer | MINALOC | Legal basis, budget, national reporting |
| Technical delivery | **[TBC: RISA or contracted]** | Architecture, build, integration, operations |
| Data controller | MINALOC | Lawful basis, DPIA, retention, subject rights |
| Data protection officer | MINALOC (designated) | Compliance, complaints, NCSA liaison |
| District implementation | Pilot districts | Roster accuracy, attestation, support |
| Independent evaluation | **[TBC: independent firm]** | Baseline, endline, integrity audit |
| Oversight | Steering committee (Section 8.2) | Phase gates, risk acceptance |

## 8.2 Governance structure

A **Steering Committee** chaired by the MINALOC Permanent Secretary, meeting quarterly, with authority to stop the programme at a gate. Members: MINALOC (policy, finance), pilot districts, RISA, NIDA, NCSA (data protection), Ministry of Finance (budget), and a non-voting independent member. A **Technical Working Group** meets monthly and owns architecture, security and interoperability decisions. A **Data Governance Group** owns the DPIA, sharing agreements, access policy and audit findings.

## 8.3 Capability requirements

The programme requires capabilities that are frequently assumed and rarely funded: product management, service design for low-literacy users, integration engineering, security engineering, data protection law, change management, and field support logistics. Where these do not exist in government, they are contracted for the build and **deliberately transferred** through pairing and documented handover (Section 14).

## 8.4 Procurement and vendor management

- Open standards and published API contracts.
- Source code ownership or escrow; no lock-in on data formats.
- Mandatory data portability and exit-assistance clauses with defined deliverables.
- Security testing obligations (penetration test before go-live and annually) with remediation SLAs.
- Performance-based payment milestones tied to gate criteria, not to delivery of artefacts.

---

# 9. Implementation plan and phase gates

The programme advances through five phases. **A gate is a decision to stop or proceed, taken by the Steering Committee on documented evidence.** Gates are not milestones.

## Phase 0 — Readiness and baseline (months 0–6)

Establish the facts the design depends on, and the authority to proceed.

Deliverables: legal opinion on digital records and attestation authority; baseline study (participation, cost per record, error rates, connectivity and SIM coverage among participants); mapping of existing registers and interoperability assessment; DPIA; data sharing agreements drafted; district selection; independent evaluator appointed; financing commitment for recurrent costs confirmed.

**Gate 0 — proceed only if:** legal basis confirmed; DPIA approved by NCSA; data sharing instruments executed or scheduled with named counterparties; baseline published; recurrent cost commitment letter in hand. If any fails, the programme pauses. This gate is the direct response to Rwanda's own documented pattern of installing systems that are never used.

## Phase 1 — Build and authorise (months 4–12, overlapping)

Deliverables: USSD application and short code provisioned; Android application for officials and facilitators; web console; integration layer; attestation and audit services; security testing; training curriculum; support model; awareness campaign design.

**Gate 1 — proceed only if:** penetration test passed with no critical findings open; USSD session load test passed at 3× peak; DPIA controls implemented and verified; training materials validated with users in all four languages; support staffing in place.

## Phase 2 — District pilot (months 12–24)

Three districts, selected on published criteria: connectivity variability, administrative capacity, population diversity, and willingness to be evaluated. Muhanga is a candidate given the existing district-level evidence base, subject to the same criteria.

Deliverables: live operation across at least 12 monthly cycles; assisted-capture pathway operational; spot audit running; helpdesk with measured response times; mid-line review; district staff trained with measured competence.

**Gate 2 — proceed to scale only if:** attestation coverage meets the pre-specified threshold **and** audited accuracy is consistent with it; self-service completion meets threshold **or** the assisted pathway is funded at the measured ratio; participant trust measure meets threshold; recurrent cost per record is within the modelled range; no unresolved critical audit finding.

## Phase 3 — Scale (months 24–36)

Rollout to additional districts in waves, sequenced by readiness rather than by political convenience. Each wave carries its own mini-gate. Interoperability expanded. National reporting integrated.

## Phase 4 — Institutionalise (from month 30)

Each priority capability acquires an accountable owner, documented purpose and data flow, service standard, risk profile, supplier model, inclusion plan, and measured baseline — the conditions under which a service survives its project.

## Timeline

| | M0–6 | M4–12 | M12–24 | M24–36 |
|---|---|---|---|---|
| Phase 0 | ██ | | | |
| Phase 1 | | ██ | | |
| Phase 2 | | | ██ | |
| Phase 3 | | | | ██ |
| Phase 4 | | | | ██ |
| Evaluation | baseline | | mid-line | endline |

---

# 10. Costs and financing

## 10.1 Cost model

Costs are driven by five variables, each measured in Phase 0:

1. **Participants reached** in pilot districts.
2. **Sessions per participant per month** (drive USSD and SMS volume).
3. **Per-session USSD and SMS fees** negotiated with mobile network operators **[TBC]**.
4. **Assisted-capture ratio**: the share of participants requiring a facilitator, and the cost per assisted record.
5. **Support load**: contacts per 1,000 participants per month.

The recurring USSD line is the item most often omitted from proposals of this type and the one most likely to kill the service after the grant ends. It must be modelled explicitly, not folded into "operating costs."

**Illustrative sensitivity.** At 0.02 USD per session, 2 sessions per participant per month, a participant base of 200,000 in the pilot implies roughly 8,000 USD per month in session fees; at a national base of 2 million it implies roughly 80,000 USD per month, or close to 1 million USD per year. The fee is **[TBC]** and the base is **[TBC]**, but the shape of the problem is already visible: **USSD at national scale is a substantial, permanent operating cost that must be budgeted before Phase 3, not discovered during it.**

## 10.2 Indicative budget

USD 4.2 million over 36 months. Percentages are firm; absolute values follow from the Phase 0 cost baseline.

| Component | Share | Indicative USD |
|---|---|---|
| 1. Governance, legal, DPIA, standards | 6% | 252,000 |
| 2. Platform build and integration | 26% | 1,092,000 |
| 3. Channel operating costs (USSD, SMS, hosting) | 12% | 504,000 |
| 4. Devices and field enablement | 8% | 336,000 |
| 5. Change management, training, awareness | 14% | 588,000 |
| 6. Pilot operations and support | 10% | 420,000 |
| 7. Monitoring, evaluation and learning | 7% | 294,000 |
| 8. Project management and contingency | 12% | 504,000 |
| 9. Institutionalisation and handover | 5% | 210,000 |
| **Total** | **100%** | **4,200,000** |

Component 5 is deliberately large. The Rwandan evidence on systems that were installed but not used points to awareness, training and utilisation monitoring as the binding constraint; underfunding them is the most reliable way to produce an unused platform.

## 10.3 Recurrent costs after the grant

By month 24 the proposal must have a signed commitment covering: hosting, USSD and SMS session fees, helpdesk staffing, maintenance, and annual security testing. Indicative recurrent envelope: **[TBC: 400,000–700,000 USD per year at national scale — MINALOC/ MINECOFIN]**. Without this commitment, Gate 0 does not pass.

## 10.4 Value for money

The value case rests on three measurable channels, each baselined in Phase 0: elimination of re-keying labour; reduction in record loss and correction; and improvement in the timeliness of district reporting. The proposal does **not** claim a benefit-cost ratio computed from borrowed elasticities, and it does not present a benefit figure before the baseline exists. A value-for-money assessment is an endline deliverable.

---

# 11. Risks

## 11.1 Risk register

| # | Risk | L | I | Mitigation | Owner |
|---|---|---|---|---|---|
| R1 | No legal basis for digital record; parallel dataset | M | H | Phase 0 legal opinion; gate 0 stop condition | MINALOC Legal |
| R2 | DPIA fails or is delayed | M | H | Early NCSA engagement; DPO appointed in month 1 | DPO |
| R3 | Attestation captured by local officials; data inflated | H | H | A4 spot audit; separation of duties; anomaly detection; publish audit results | MINALOC + evaluator |
| R4 | Exclusion of poorest and least connected participants | H | H | Assisted pathway funded; exclusion indicators; equity targets | Districts |
| R5 | USSD fees make national operation unaffordable | M | H | Model in Phase 0; negotiate MNO agreement; SMS fallback; alternative channels | MINECOFIN |
| R6 | Platform built but not used (the Rwandan precedent) | H | H | Awareness budgeted at 14%; utilisation monitoring; leadership use of the same tools | MINALOC |
| R7 | Integration with NIDA/residency registers unavailable | M | H | Early agreements; fallback roster with reconciliation queue | RISA |
| R8 | Vendor lock-in | M | M | Portability clauses, escrow, open standards | Procurement |
| R9 | Privacy breach erodes public trust | L | H | Minimisation, encryption, audit, incident response, transparent reporting | DPO |
| R10 | Recurrent costs unfunded at exit | M | H | Commitment letter as gate 0 condition | MINECOFIN |
| R11 | Pilot district selection becomes political | M | M | Published criteria; independent confirmation | Steering Committee |
| R12 | USSD/SMS single point of failure with MNO | M | M | Dual-operator strategy; SMS fallback; paper reconciliation protocol | Technical WG |

## 11.2 Risk appetite and stop conditions

The programme will stop, not proceed on a waiver, if: legal basis is absent; the DPIA is not approved; or audited accuracy contradicts reported attestation coverage at Gate 2. These are stated in advance so that stopping is a governance decision rather than a failure of nerve.

---

# 12. Monitoring, evaluation and learning

## 12.1 Design

The evaluation uses a **stepped-wedge cluster design**: districts are rolled out in randomised or readiness-sequenced waves, so that districts not yet live serve as a comparison group. This yields a credible estimate of effect at low cost and without withholding the programme from anyone permanently — a design that is both more rigorous and more ethical than a before-and-after study, and one that the phased rollout makes essentially free.

## 12.2 Indicators

| Level | Indicator | Baseline | Target | Source |
|---|---|---|---|---|
| Integrity | Attestation coverage (share at A2+) | 0 | **[TBC]** | Platform |
| Integrity | Audited accuracy vs reported attendance | **[TBC]** | within **[TBC]** pts | Spot audit |
| Reach | Participants recorded digitally, by sex, age, disability | 0 | **[TBC]** | Platform |
| Equity | Share of records assisted vs self-service | n/a | monitored, not minimised | Platform |
| Equity | Participation rate of poorest quintile | **[TBC]** | no decline | Survey |
| Timeliness | Days from session to district aggregate | **[TBC]** | < 7 | Platform |
| Quality | Re-keying eliminated (dual-entry incidents) | **[TBC]** | 0 | Audit |
| Trust | Participant trust in data handling | **[TBC]** | **[TBC]** | Survey |
| Use | Districts using data in planning cycle | 0 | 3 of 3 | Document review |
| Cost | Cost per verified record | **[TBC]** | within model | Finance |

Service quality is assessed across the nine dimensions used in the Rwandan e-government literature — accessibility, availability, awareness, responsiveness, information quality, information security, ease of use, support and cost — with a fixed instrument, so that results are comparable across waves.

## 12.3 Learning questions

1. Does attestation actually resist capture, or does it merely relocate it?
2. At what point does assisted capture stop being a bridge and become the system?
3. Does digital recording change who participates, and in which direction?
4. What is the real marginal cost of a verified record at each scale?

## 12.4 Reporting cadence

Monthly operational dashboard to the Technical Working Group; quarterly narrative and financial report to the Steering Committee and donor; annual public summary including access statistics and audit findings; endline evaluation published in full, including negative findings.

---

# 13. Inclusion and safeguards

- **Assisted pathway by design.** The estimated share of participants who cannot self-serve is a Phase 0 output and a Phase 2 budget input. The programme does not assume universal self-service.
- **Language.** Kinyarwanda, English, French and Swahili across all channels, with Kinyarwanda as the default for participant-facing flows.
  - *Reference-build status (M5).* The milestone ships complete Kinyarwanda, English and French for participant-facing flows, with Kinyarwanda as the default and `<html lang>` following the choice. Swahili is deliberately **not** machine-guessed: a reviewed translation must be commissioned before it is shown to participants. Officer analysis screens remain English pending the same review. This is a status note on the working build, not a change to the language commitment.
- **Disability.** USSD flows tested with screen-reader users where handsets permit; assisted capture available as of right, not as exception.
- **Exemptions.** Exempt participants are recorded as exempt with reason category, not as absent, so that the data does not misrepresent them.
- **No punitive automation.** The platform does not automatically trigger sanctions. It produces evidence; the legally defined process decides. The specific patterns excluded for this reason — automatic absence fines and a payment ledger, villager leaderboards, attendance forecasts, self-service QR/GPS check-in, bundled-credential logins and CDN dependencies — are listed with their reasoning in §6.9, so the same proposals can be answered consistently during procurement.
- **Complaints.** A named channel for participants to contest a record, with a published response standard.

---

# 14. Sustainability and exit

The programme is designed to end. Handover requires: a signed recurrent budget line; a staffed service desk with runbooks; documented architecture and open interfaces; trained district super-users; a maintenance contract; and a published service standard with an owner. The exit test is simple: **can the platform run for twelve months after the last donor disbursement without a project team?**

Vendor exit is tested separately: full data export in an open format, verified by the government, before contract close.

---

# 15. Decision requested

The Steering Committee and the financing partner are asked to approve:

1. **Phase 0 funding** of USD **[TBC]** to establish the legal basis, baseline, DPIA and interoperability position, with the express understanding that the programme stops at Gate 0 if those conditions are not met.
2. **The governance structure** in Section 8, including an independent member with authority to call a stop.
3. **The attestation-based integrity model** in Section 6.4 as the non-negotiable core of the design.
4. **The evaluation design** in Section 12, including publication of negative findings.

Approval of Phase 0 is not approval of the platform. That decision belongs to Gate 0, on evidence.

---

# Annex A — Assumptions and placeholder register

| ID | Placeholder | Owner | Due |
|---|---|---|---|
| P1 | Governing legal instrument for Umuganda | MINALOC Legal | Before Gate 0 |
| P2 | Participant base and distribution | MINALOC Planning | Month 3 |
| P3 | Cost per record, current paper process | MINALOC Finance | Month 3 |
| P4 | Current error/loss/alteration rates | Independent evaluator | Month 4 |
| P5 | SIM and handset coverage among participants | NISR / survey | Month 4 |
| P6 | USSD and SMS per-session fees | MNO negotiation | Month 5 |
| P7 | Retention period | MINALOC Legal + NCSA | Month 4 |
| P8 | Existing residency register owner and access route | RISA / NIDA | Month 3 |
| P9 | Recurrent budget commitment | MINECOFIN | Before Gate 0 |
| P10 | Pilot district selection outcome | Steering Committee | Month 5 |
| P11 | Assisted-capture ratio | Phase 0 survey | Month 4 |
| P12 | Attestation coverage and accuracy thresholds | Technical WG + evaluator | Before Gate 2 |
| P13 | Whether any absence sanction exists, and its legal basis and amount (referenced in §6.9; **not** implemented by this platform) | MINALOC Legal | Before Gate 0 |

---

# Annex B — Channel capability matrix

| Capability | USSD | Android (official) | Web console | Agent-assisted |
|---|---|---|---|---|
| Declare attendance (A0) | ✓ | ✓ | – | ✓ (flagged) |
| Peer attestation (A1) | ✓ | ✓ | – | – |
| Official attestation (A2) | – | ✓ | ✓ | – |
| Work-output capture (A3) | – | ✓ | ✓ | ✓ |
| Roster changes | – | ✓ | ✓ (dual control) | – |
| Offline capture | ✗ (impossible) | ✓ | – | ✓ |
| Photo evidence | – | ✓ | ✓ | ✓ |
| Bulk import | – | – | ✓ | – |
| Audit review | – | – | ✓ | – |
| Data export | – | – | ✓ (logged) | – |
| Identity attribute change | – | – | ✗ (NIDA only) | – |

---

# Annex C — Core data model

Reference geography follows Rwanda's administrative hierarchy (Province → District → Sector → Cell → Village). The platform bundles a generated reference file from the National Institute of Statistics of Rwanda (NISR) **Village Boundary 2022** open-data layer (2022 census mapping; Ministerial Order N° 006/07.01 of 16/08/2006): 5 provinces, 30 districts, 416 sectors, 2,148 cells and 14,823 mapped villages. NISR/MINALOC put the gazetted total at 14,837 villages; the 14-village difference is recorded as `[TBC: missing villages — MINALOC/NISR]` and those rows are not invented. Entity ids are the NISR numeric codes; names repeat across districts and sectors and are display labels only.

- **Province** (id, name)
- **District** (id, province_id, name, code)
- **Sector** (id, district_id, name) — sits between cell and district in programme administration
- **Cell** (id, sector_id, name)
- **Village / Umudugudu** (id, cell_id, name, code)
- **Household** (id, village_id, head_person_id, effective_from, effective_to)
- **Person** (id, national_id [nullable, unique], names, sex, dob, disability_flag, phone_msisdn, status)
- **HouseholdMembership** (household_id, person_id, role, effective_from, effective_to)
- **Session** (id, village_id, date, start_time, end_time, expected_participants)
- **Attendance** (id, session_id, person_id, capture_channel, capture_actor_id, attestation_level, attested_by, attested_at, assisted_flag, sync_hash, created_at)
- **WorkItem** (id, session_id, description, location, output_quantity, output_unit, evidence_ref)
- **WorkAssignment** (work_item_id, person_id)
- **AuditSample** (id, session_id, sampled_person_ids, verified_present, verified_by, verified_at, discrepancy_flag)
- **AuditEvent** (id, actor_id, action, entity, entity_id, purpose_code, timestamp, ip_or_msisdn)
- **ConsentOrNotice** (person_id, notice_version, language, acknowledged_at)

Design notes: all temporal entities are bitemporal (effective and recorded dates); no hard deletes on attendance; `national_id` nullable so that unregistered participants are representable rather than excluded.

---

# Annex D — Attestation integrity rules

1. A record's displayed class is the **lowest** attestation level among its supporting evidence.
2. Official attestation (A2) may not be performed by the same actor who captured the record (A0).
3. Any change to an attested record creates a new version and an audit event; the prior version remains retrievable.
4. Spot audit sampling is stratified by village and must include at least one village per sector per quarter **[TBC: rate — evaluator]**.
5. If audited accuracy for a village falls below threshold in two consecutive audits, that village's records are flagged in all downstream reports until remediated.
6. Dashboard totals must display the attestation distribution alongside any headline number.
7. Assisted records are reported separately and never merged into self-service counts.

---

# Annex E — Logframe summary

See `logframe.csv` for the machine-readable version. The summary table below is for narrative purposes.

| Level | Result | Key indicator |
|---|---|---|
| Impact | Decisions on community work informed by timely, defensible data | Use of data in district planning cycles (3 of 3 pilot districts) |
| Outcome 1 | Digital capture at point of occurrence with attested integrity | Attestation coverage; audited accuracy |
| Outcome 2 | Data used in routine planning and reporting | Reporting latency; dual-entry incidents |
| Outcome 3 | Governed, funded, trusted service | Recurrent budget line; trust measure; DPIA compliance |
| Output 1 | Legal and governance instruments in place | Instruments executed |
| Output 2 | Residency-bound roster operational | Villages with valid roster |
| Output 3 | USSD and Android channels live | Uptime; completion rate |
| Output 4 | Attestation and audit capability live | Audit cycles completed |
| Output 5 | Interoperability interfaces live | Interfaces in production |
| Output 6 | Training and awareness delivered | Staff competence; awareness reach |
| Output 7 | Support operational | Response time; resolution rate |
| Output 8 | Evaluation delivered | Baseline, mid-line, endline published |

---

# Annex F — Cost model worksheets

**F1. USSD/SMS monthly cost**
`cost = participants × sessions_per_participant × fee_per_session + sms_fallback_count × fee_per_sms`

**F2. Assisted capture cost**
`cost = participants × assisted_ratio × minutes_per_assisted_record / 60 × facilitator_hourly_rate`

**F3. Support cost**
`cost = participants / 1000 × contacts_per_1000 × cost_per_contact`

**F4. Cost per verified record**
`cost = (build_amortised + opex) / verified_records_in_period`

Each formula is populated in Phase 0. Until then, Section 10.2 stands on percentage allocation, which is defensible; absolute figures are not.

---

# Annex G — References and citation notes

The entries below are reproduced from the source synthesis underpinning this proposal. **Titles, DOIs and page numbers must be verified before submission; several entries could not be independently confirmed.**

| Ref | Claim it supports in this document | Caveat |
|---|---|---|
| Raghunath 2024 | Dual USSD/Android deployment; USSD preference among both handset types; USSD bounded by protocol | Enterprise directory, not attendance. Cannot support attendance-verification claims. |
| Sholanke 2026 | USSD usability with local-language design; 80% completion | Wallet use case; single study. |
| Agbaje 2026 | USSD health pilot retention, satisfaction, operating cost | **Arithmetic does not reconcile: USD 125 × 19 months = 2,375, not 2,580.** Do not cite the cost figure until reconciled. Operating cost appears marginal, not total. |
| Adewusi 2025 | USSD authentication strengths and weaknesses; SIM/PIN/token design; SMS fallback | **"45% faster (8s vs 12–15s)" is internally inconsistent** — 8 vs 12 is 33%, 8 vs 15 is 47%. Cite the range, not the point estimate. **"JWT as a factor" is a conceptual error** and is corrected in Section 6.5. |
| Ningrum 2026 | Offline/local-storage patterns; PACMAD evaluation | Applies to installed applications only; not to USSD. |
| Urbieta 2026 | Governance-before-automation sequencing; four-phase structure | Framework paper; not Rwanda-specific. |
| Oladele 2023 | Multilingual menu design; workflow routing | Not a Rwandan source; language set differs. |
| Ibor 2024 | Identity consolidation; interoperability as precondition; cross-border trust gaps | Identity/interoperability focus; cannot support reporting claims (the predecessor draft cited it for reporting). |
| Mutimukwe 2017 / 2019 | Privacy concern among Rwandan citizens; weak existing privacy practice | **Pre-dates Law No. 058/2021**; must be read alongside current statute. |
| Mamuye 2022 | Health enterprise architecture; Citizen Service Bus; national ID linkage | Architecture description is four years old; verify current state. |
| Uwanyirigira 2026 | Muhanga District: online delivery, data security, participation, interoperability associated with service delivery | Only Rwanda-specific quantitative source. **Reported 85.8% variance is implausibly high for perceptual survey data**; treat as directional. |
| Twinamasiko 2026 | Role-based access control, data quality, auditability; super-user enablement | Design guidance, not Rwanda-specific. |
| Samsodin 2026 | Integrative change frameworks (Lewin, ADKAR, Kotter, E/O) | Framework synthesis; no Umuganda application. |
| Mukamurenzi 2019 | Document-tracking installed in 3 of 39 institutions; 11.8% Irembo awareness in 2017; nine service-quality dimensions | **2017 awareness figure is nine years old** and concerns a different service; use as precedent, not as current baseline. |

**Statutory and institutional references**

- Law No. 058/2021 of 13/10/2021 on the protection of personal data and privacy.
- National Institute of Statistics of Rwanda (NISR) — *Village Boundary 2022* open data (2022 census mapping; Ministerial Order N° 006/07.01 of 16/08/2006), the bundled reference geography for provinces, districts, sectors, cells and villages.
- National Cyber Security Authority (NCSA) — supervisory authority.
- NIDA — national identification.
- Irembo — government e-services platform.
- MINALOC — Umuganda policy owner **[cite governing instrument — TBC]**.
