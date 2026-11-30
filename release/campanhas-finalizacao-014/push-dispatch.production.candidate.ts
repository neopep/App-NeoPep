import { createClient } from "npm:@supabase/supabase-js@2.80.0";
import webpush from "npm:web-push@3.6.7";

export const validEndpoint = (value: string) =>
  /^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)\/[A-Za-z0-9_/?=&%:.~-]+$/.test(
    value,
  );

export async function sameSecret(a: string, b: string) {
  const digest = async (value: string) =>
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(value),
      ),
    );

  const [first, second] = await Promise.all([
    digest(a),
    digest(b),
  ]);

  let difference = 0;

  for (let index = 0; index < first.length; index++) {
    difference |= first[index] ^ second[index];
  }

  return difference === 0;
}

Deno.serve(async (request: Request) => {
  const response = (status: number, body: object) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });

  if (request.method !== "POST") {
    return response(405, { error: "method" });
  }

  const configuredSecret =
    Deno.env.get("NEO_PUSH_CRON_SECRET") || "";

  if (configuredSecret.length < 32) {
    return response(503, {
      error: "configuration_pending",
    });
  }

  const receivedSecret =
    request.headers.get("x-neo-cron-secret") || "";

  if (
    receivedSecret.length > 256 ||
    !(await sameSecret(receivedSecret, configuredSecret))
  ) {
    return response(401, {
      error: "unauthorized",
    });
  }

  const publicKey =
    Deno.env.get("NEO_VAPID_PUBLIC_KEY");

  const privateKey =
    Deno.env.get("NEO_VAPID_PRIVATE_KEY");

  const subject =
    Deno.env.get("NEO_VAPID_SUBJECT");

  if (!publicKey || !privateKey || !subject) {
    return response(503, {
      error: "configuration_pending",
    });
  }

  try {
    webpush.setVapidDetails(
      subject,
      publicKey,
      privateKey,
    );

    const client = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      },
    );

    // Lembretes pessoais.
    const reminders = await client.rpc(
      "neo_push_claim",
    );

    if (reminders.error) {
      throw new Error("claim");
    }

    // Publicações da comunidade.
    const community = await client.rpc(
      "neo_community_push_claim",
    );

    // Conversas privadas.
    const support = await client.rpc(
      "neo_support_push_claim",
    );

    // Optional financial sweep: disabled by DB gate until device validation.
    // Failure here must not interrupt existing queues.
    const shopSweep=await client.rpc("neo_shop_notice_sweep_v1").catch(()=>({error:true}));
    // Biblioteca e atualizações de pedidos.
    const events = await client.rpc(
      "neo_event_push_claim",
    );

    // Fila adicional de campanhas, isolada: erro aqui não interrompe notificações oficiais.
    const campaigns = await client.rpc("neo_campaign_push_claim");
    const adminNotices=await client.rpc("neo_campaign_admin_push_claim_v1").catch(()=>null);

    /*
     * Uma fila opcional indisponível não impede as outras.
     * A fila principal de lembretes continua obrigatória.
     */
    const jobs = [
      ...(!adminNotices||adminNotices.error?[]:adminNotices.data||[]),
      ...(reminders.data || []),

      ...(community.error
        ? []
        : community.data || []),

      ...(support.error
        ? []
        : support.data || []),

      ...(events.error
        ? []
        : events.data || []),

      ...(campaigns.error
        ? []
        : campaigns.data || []),
    ];

    let sent = 0;
    let failed = 0;
    let shopSuppressed = 0;

    await Promise.all(
      jobs.map(
        async (job: {
          id: string;
          endpoint: string;
          kind?: string;
          title?: string;
          body?: string;
          official_campaign_id?: string;
          campaign_id?: string;
          campaign_channel?: string;
          keys: {
            p256dh: string;
            auth: string;
          };
        }) => {
          let outcome = "retry";

          try {
            if (!validEndpoint(job.endpoint)) {
              throw new Error("endpoint");
            }

            const payload: {
              tag: string;
              kind?: string;
              title?: string;
              body?: string;
              campaign_id?: string;
              campaign_channel?: string;
            } = {
              tag: job.id,
            };

            if (
              [
                "community",
                "support",
                "library",
                "shop",
                "campaign",
                "campaign_admin",
              ].includes(job.kind || "")
            ) {
              payload.kind = job.kind;

              if (job.title) {
                payload.title = job.title;
              }

              if (job.body) {
                payload.body = job.body;
              }
            }

            if(job.kind==="campaign_admin"){
              const checked=await client.rpc("neo_campaign_admin_push_check_v1",{p_id:job.id});
              if(checked.error||typeof checked.data!=="boolean")throw new Error("admin_notice_check");
              if(!checked.data){await client.rpc("neo_campaign_admin_push_finish_v1",{p_id:job.id,p_outcome:"suppressed"});return;}
            }
            if(job.kind==="campaign"&&job.official_campaign_id){
              const checked=await client.rpc("neo_campaign_official_push_check_014",{p_id:job.id});
              if(checked.error||checked.data!==true)return;
              payload.campaign_id=job.official_campaign_id;
            }
            if(job.kind==="campaign_admin"&&job.campaign_id&&["app","wa"].includes(job.campaign_channel||"")){
              payload.campaign_id=job.campaign_id;
              payload.campaign_channel=job.campaign_channel;
            }
            let ttl=300;
            if(job.kind==="shop"){
              const checked=await client.rpc("neo_shop_notice_push_check_v1",{p_id:job.id});
              if(checked.error||typeof checked.data?.send!=="boolean")throw new Error("shop_check");
              if(!checked.data.send){
                // Stop retrying stale jobs without pretending they were sent.
                const suppressed=await client.rpc("neo_shop_notice_suppress_v1",{p_id:job.id});
                if(suppressed.error)throw new Error("shop_suppress");
                if(suppressed.data===true){shopSuppressed++;return;}
                throw new Error("shop_check_changed");
              }
              if(!Number.isInteger(checked.data.ttl)||checked.data.ttl<1||checked.data.ttl>300)throw new Error("shop_ttl");
              ttl=checked.data.ttl;
            }
            await webpush.sendNotification(
              {
                endpoint: job.endpoint,
                keys: job.keys,
              },
              JSON.stringify(payload),
              {
                TTL: ttl,

                urgency:
                  job.kind === "support" ||
                  job.kind === "shop"
                    ? "high"
                    : "normal",

                topic: job.id.replaceAll("-", ""),
                timeout: 10000,
              },
            );

            outcome = "sent";
            sent++;
          } catch (error) {
            const statusCode = (
              error as {
                statusCode?: number;
              }
            ).statusCode;

            if (
              statusCode === 404 ||
              statusCode === 410
            ) {
              outcome = "gone";
            }

            failed++;
          }

          const finishFunction =
            job.kind === "campaign_admin" ? "neo_campaign_admin_push_finish_v1" : job.kind === "campaign"
              ? "neo_campaign_push_finish"
              : job.kind === "support"
                ? "neo_support_push_finish"
              : job.kind === "community"
                ? "neo_community_push_finish"
                : [
                      "library",
                      "shop",
                    ].includes(job.kind || "")
                  ? "neo_event_push_finish"
                  : "neo_push_finish";

          const finished = await client.rpc(
            finishFunction,
            {
              p_id: job.id,
              p_outcome: outcome,
            },
          );

          if (finished.error && job.kind!=="campaign_admin") {
            throw new Error("finish");
          }
        },
      ),
    );

    return response(200, {
      sent,
      failed,
      shop_suppressed:shopSuppressed,
      ...(shopSweep.error?{shop_sweep_available:false}:{}),

      ...(community.error
        ? { community_available: false }
        : {}),

      ...(support.error
        ? { support_available: false }
        : {}),

      ...(events.error
        ? { events_available: false }
        : {}),

      ...(campaigns.error
        ? { campaign_available: false }
        : {}),
    });
  } catch {
    return response(500, {
      error: "dispatch_failed",
    });
  }
});