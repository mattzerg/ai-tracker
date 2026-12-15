import type { APIRoute, GetStaticPaths } from "astro";
import { eventsForEntity, loadSkills } from "../../lib/data.ts";
import type { Skill } from "../../../schemas/index.ts";

export const getStaticPaths: GetStaticPaths = () =>
  loadSkills().map((s) => ({ params: { id: s.id }, props: { skill: s } }));

export const GET: APIRoute = ({ props }) => {
  const skill = (props as { skill: Skill }).skill;
  const body = JSON.stringify({ ...skill, events: eventsForEntity(skill.id) }, null, 2);
  return new Response(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
};
