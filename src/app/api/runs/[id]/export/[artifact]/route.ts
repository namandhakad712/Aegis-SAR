/**
 * GET /api/runs/[id]/export/[artifact]
 *   artifact = spec     -> AGENT_SPEC.md   (text/markdown)
 *   artifact = geojson  -> tip_and_cue.geojson (application/geo+json)
 *   artifact = config   -> pipeline_config.json (application/json)
 *
 * Re-executes the persisted run's exact configuration through the canonical
 * kernel (deterministic) and builds all three artifacts from the genuine
 * kernel output, so exports always match the run record — including the full
 * GeoJSON feature list.
 */

import { isValidId } from '@/lib/api/guard';
import { buildSavedRunArtifacts } from '@/lib/runs/service';

type Context = { params: Promise<{ id: string; artifact: string }> };

export async function GET(_request: Request, ctx: Context) {
  const { id, artifact } = await ctx.params;
  if (!isValidId(id)) return Response.json({ error: 'Run not found.' }, { status: 404 });

  // Single re-execution builds spec + geojson + config from real alert objects.
  const artifacts = await buildSavedRunArtifacts(id);
  if (!artifacts) return Response.json({ error: 'Run not found.' }, { status: 404 });

  switch (artifact) {
    case 'spec':
      return new Response(artifacts.spec, {
        headers: {
          'content-type': 'text/markdown; charset=utf-8',
          'content-disposition': `attachment; filename="AGENT_SPEC_${id}.md"`,
        },
      });
    case 'geojson':
      return new Response(JSON.stringify(artifacts.geojson, null, 2), {
        headers: {
          'content-type': 'application/geo+json',
          'content-disposition': `attachment; filename="tip_and_cue_${id}.geojson"`,
        },
      });
    case 'config':
      return new Response(JSON.stringify(artifacts.config, null, 2), {
        headers: {
          'content-type': 'application/json',
          'content-disposition': `attachment; filename="pipeline_config_${id}.json"`,
        },
      });
    default:
      return Response.json(
        { error: 'Unknown artifact. Use spec | geojson | config.' },
        { status: 400 }
      );
  }
}
