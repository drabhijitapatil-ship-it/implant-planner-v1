"""Implanr Tutor — the AI clinical-teaching agent, Phases 1–5 (spec v2.1).

engine   deterministic rulebook engine (36 rules)       library  seed data, evidence search, known keys
adapter  case record → phase-capped record, sites       checks   citation check, coverage, number check, hint gate
prompt   prompts for tutor, curator, literature triage  service  sessions, runs, knowledge base, literature watch
pubmed   NCBI E-utilities client                        routes   /api/tutor endpoints
"""
