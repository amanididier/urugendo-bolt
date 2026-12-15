-- Restore canonical operator rows referenced by existing agency profiles.
INSERT INTO public.operators (id, name, emoji, gradient, branches)
VALUES
  ('00000000-0000-0000-0000-000000000004'::uuid, 'Fasta', '🚌', 'linear-gradient(135deg, #2563EB, #0EA5E9)', ARRAY['Kigali','Musanze','Muhanga','Nyagatare','Rubavu','Rusizi']::text[]),
  ('6bff9fbd-8c47-435e-aeca-3b35d82b6057'::uuid, 'Virunga Express', '🚌', 'linear-gradient(135deg, #16A34A, #0D9488)', ARRAY['Kigali','Musanze','Rubavu']::text[])
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    emoji = COALESCE(public.operators.emoji, EXCLUDED.emoji),
    gradient = COALESCE(public.operators.gradient, EXCLUDED.gradient),
    branches = EXCLUDED.branches;

-- Approved agents can create departures only for their own agency and assigned branch.
DROP POLICY IF EXISTS trips_agent_insert ON public.trips;
CREATE POLICY trips_agent_insert
  ON public.trips FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      JOIN public.agency_agents aa ON aa.user_id = p.id
      JOIN public.branches b ON b.id = aa.branch_id
      JOIN public.operators o ON o.id = p.operator_id
      WHERE p.id = (SELECT auth.uid())
        AND p.role = 'agent'
        AND lower(COALESCE(p.status, '')) = 'approved'
        AND aa.is_approved IS TRUE
        AND lower(COALESCE(aa.status, '')) = 'approved'
        AND p.operator_id = trips.operator_id
        AND lower(o.name) = lower(b.agency_name)
        AND trips.origin_branch_id = aa.branch_id
        AND trips.branch_id = aa.branch_id
        AND lower(COALESCE(trips.origin_branch, '')) = lower(b.name)
    )
  );
