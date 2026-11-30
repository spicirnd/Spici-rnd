# Spici AI (`@spici`) — Knowledge Bot Architecture & Data Pipeline

> **Goal:** Turn **Spici** into a curated **Spirituality & Science Knowledge Bot** (similar to how `@grok` replies inside a feed), where every answer is grounded **only** in your private documents, Indian philosophical/Puranic texts, scientific papers, personal experiences, and your custom reply rules — without leaking your data to train external public models.

---

## 1. Visual Flow (How It Works)

```mermaid
flowchart LR
    A["1. Your Knowledge Sources\n(Scriptures, Science PDFs,\nPersonal Notes, Style Rules)"] --> B["2. Split & Index\n(Break into clean paragraphs\n+ Vector Embeddings)"]
    B --> C[("3. Private Knowledge Vault\n(Your Vector Database)")]

    U["User on Spici Feed\n('@spici explain this...')"] --> R["4. Retriever\n(Finds top matching notes\nfrom your Vault)"]
    C --> R
    R --> L["5. LLM + Your Bot Config\n(System Prompt: Your Tone,\nRules & Citations)"]
    L --> O["6. Verified Reply\n(Answers in your style\nwith exact references)"]
```

### Simple Text View
`[Your Docs & Rules]` ➔ `[Private Vector DB]` ➔ `(User asks @spici)` ➔ `[Search Matching Notes]` ➔ `[LLM + Your Persona]` ➔ `[Reply in Your Style + Sources]`

---

## 2. Step-by-Step Data Pipeline (Easy Example)

Suppose you want `@spici` to answer questions using **both** Indian spiritual wisdom and modern science, strictly in your voice.

### Step 1: Collect & Configure (`Knowledge Vault` + `Bot Rules`)
1. **Your Data (Documents):**
   - Spiritual notes, personal experiences, Upanishad / Purana summaries.
   - Science papers, R&D experiments, AI/neuroscience notes.
2. **Your Bot Config (How it must behave):**
   - *Persona:* Honest explorer, respectful of both lived spiritual experience and scientific evidence.
   - *Rule:* "Never guess. Answer using only saved Spici Vault notes. Always cite the source."

### Step 2: Chunk & Store (Indexing)
- Large books or PDFs are split into small, searchable paragraphs (**chunks**).
- Each chunk is tagged (`Spirituality`, `Science`, `Personal Experience`) and converted into a mathematical representation (**embedding**) saved in **your own database** (e.g., Supabase `pgvector`, Qdrant, or Chroma).
- **Privacy Guarantee:** Your documents sit in *your* database. Public AI providers do not own or train on your private vault.

### Step 3: User Asks `@spici` on the Feed
- **Example User Question:**
  > *"Hey @spici, how do ancient breath practices connect with modern neuroscience?"*
- **What happens behind the scenes:**
  1. **Search (Retrieval):** The system searches your Knowledge Vault and pulls the top 3–5 matching paragraphs (for example, your Pranayama notes + your `Balban et al. (2023)` breathwork study note).
  2. **Prompt Assembly:** It sends *only those retrieved snippets* + *your Bot Rules* + *the user's question* to the LLM.
  3. **Reply Generation:** The LLM writes a clear answer strictly from your notes, in your style, and attaches the source links.

### Step 4: Example `@spici` Output
> **@spici:** Based on Spici's R&D Vault, slow nasal exhale breathing activates parasympathetic vagal tone and reduces scattered attention before deep study (*Ref: Balban et al., 2023; Spici Experiment #01*). In Indian contemplative traditions, observing the breath settles mental noise so awareness becomes steady.

---

## 3. Two-Phase Build Roadmap

| Phase | Where It Runs | What It Does | Best For |
| :--- | :--- | :--- | :--- |
| **Phase 1: Free Local Prototype** | Inside `index.html` (`localStorage`) | Adds a **Knowledge Vault** tab (save notes + bot style rules) and `@spici` auto-reply in Feed comments using smart keyword/tag matching. | Testing the experience immediately with $0 server cost. |
| **Phase 2: Real AI Production** | Backend API + Vector DB + Gemini/Open-Weight LLM | Real PDF/doc upload, semantic vector search (RAG), natural Telugu/English/Hindi AI answers, and mobile app sync (Play Store / App Store). | Launching globally to real users. |

---

## 4. Why Users Will Choose Spici Over Generic Chatbots
1. **Curated Trust:** Generic AI mixes random internet noise; `@spici` answers strictly from **verified Science + authentic Indian Spiritual sources** curated by you.
2. **Your Unique Voice:** Configured with your philosophy (*"Beyond Human Limitation"* — curiosity + evidence + lived experience).
3. **Full Data Ownership:** You control what goes into the Knowledge Vault, how it is cited, and who can access it.

---

## 5. Activating Live Multi-User Database, Email OTP & Video Storage (Supabase Setup)

Because GitHub Pages serves static files (`index.html`, `about.html`, `blog.html`, `queries.html`), `spici.js` already includes full **Supabase Auth + Postgres + Storage** hooks. To turn on live inbox Email OTP, global cross-device logins, and real-time post/video uploads:

1. Create a free project at `supabase.com`.
2. In **Authentication → Providers → Email**, enable **Confirm email** (use OTP template `{{ .Token }}` in **Email Templates → Confirm signup** so users enter the 6-digit code in Spici).
3. In **Storage**, create a public bucket named `spici-media` (for profile photos, post images, and reel videos).
4. Run this SQL in **Supabase → SQL Editor**:

```sql
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique not null,
  name text not null,
  email text not null,
  phone text default '',
  focus text default 'Both',
  bio text default '',
  avatar_url text default '',
  streak int default 1,
  created_at timestamptz default now()
);

create table if not exists public.posts (
  id text primary key,
  author_id text not null,
  category text not null,
  mood text default 'Peaceful',
  text text not null,
  image_url text default '',
  source_url text default '',
  date_key text not null,
  created_label text default 'Today',
  created_at timestamptz default now()
);

create table if not exists public.reels (
  id text primary key,
  author_id text not null,
  realm text not null,
  mode text default 'video',
  title text not null,
  caption text default '',
  credit text default '',
  image_url text default '',
  video_url text default '',
  created_at timestamptz default now()
);

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.reels enable row level security;

create policy "Public read profiles" on public.profiles for select using (true);
create policy "Self upsert profiles" on public.profiles for insert with check (auth.uid() = id);
create policy "Self update profiles" on public.profiles for update using (auth.uid() = id);

create policy "Public read posts" on public.posts for select using (true);
create policy "Auth insert posts" on public.posts for insert with check (auth.role() = 'authenticated');

create policy "Public read reels" on public.reels for select using (true);
create policy "Auth insert reels" on public.reels for insert with check (auth.role() = 'authenticated');
```

5. Open [spici.js](file:///c:/Users/shiva/OneDrive/Desktop/Spicirnd/spici.js), fill in `SPICI_CLOUD_CONFIG` (`supabaseUrl` and `supabaseAnonKey`), and push to GitHub.
