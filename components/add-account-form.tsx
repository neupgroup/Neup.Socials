"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Script from "next/script";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@neup/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@neup/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@neup/components/ui/select";
import { Input } from "@neup/components/ui/input";
import { Label } from "@neup/components/ui/label";
import { Checkbox } from "@neup/components/ui/checkbox";
import {
  ArrowLeft,
  Loader2,
  Facebook,
  Instagram,
  Twitter,
  Linkedin,
} from "lucide-react";
import { useToast } from "@neup/core/hooks/useToast";
import { getFacebookAuthUrl } from "@/services/facebook/auth";
import { FACEBOOK_AUTH_INTENTS } from "@/services/facebook/auth-intents";
import { getInstagramAuthUrl } from "@/services/instagram/auth";
import { getLinkedInAuthUrl } from "@/services/linkedin/auth";
import {
  createConnectedAccountAction,
  connectWhatsAppAccountAction,
} from "@/services/accounts/actions";
import {
  addPreverifiedWhatsAppNumberAction,
  createWhatsAppEmbeddedSignupStateAction,
  validateWhatsAppEmbeddedSignupStateAction,
  exchangeWhatsAppAccessTokenAction,
  logWhatsAppEmbeddedSignupErrorAction,
} from "@/services/whatsapp/embedded-signup";

const formSchema = z
  .object({
    platform: z.enum(
      ["Facebook", "Instagram", "Twitter", "LinkedIn", "WhatsApp"],
      { required_error: "Please select a platform." },
    ),
    facebookIntents: z.array(z.enum(FACEBOOK_AUTH_INTENTS)).optional(),
    whatsappConnectMode: z
      .enum(["manual", "embedded", "preverified"])
      .optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    phoneNumberId: z.string().optional(),
    accessToken: z.string().optional(),
  })
  .refine(
    (data) => {
      if (data.platform === "Twitter") {
        return !!data.username && !!data.password;
      }
      return true;
    },
    {
      message: "Username and password are required for Twitter.",
      path: ["username"],
    },
  )
  .refine(
    (data) => {
      if (data.platform === "WhatsApp") {
        if (
          data.whatsappConnectMode === "embedded" ||
          data.whatsappConnectMode === "preverified"
        ) {
          return true;
        }
        return !!data.phoneNumberId && !!data.accessToken;
      }
      return true;
    },
    {
      message: "Phone Number ID and Access Token are required for manual mode.",
      path: ["phoneNumberId"],
    },
  )
  .refine(
    (data) => {
      if (data.platform === "Facebook") {
        return !!data.facebookIntents && data.facebookIntents.length > 0;
      }
      return true;
    },
    {
      message: "Select at least one Facebook intention.",
      path: ["facebookIntents"],
    },
  );

type FormValues = z.infer<typeof formSchema>;

type AddAccountFormProps = {
  embeddedSignupConfigId: string | null;
  oauthStatus?: { success: boolean; message: string };
};

const WhatsAppIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
    <path d="M.052 24l1.688-6.164a11.91 11.91 0 01-1.74-6.36C.002 5.075 5.373 0 12.002 0s11.998 5.074 11.998 11.474c0 6.4-5.372 11.475-11.998 11.475a11.859 11.859 0 01-5.94-1.542L.052 24zm6.65-3.666a9.888 9.888 0 0011.082-9.556c0-5.473-4.437-9.91-9.91-9.91-5.473 0-9.91 4.437-9.91 9.91a9.89 9.89 0 003.834 7.62l-1.12 4.09 4.2-1.074zM12.002 2.148c4.34 0 7.864 3.525 7.864 7.864s-3.524 7.864-7.864 7.864-7.864-3.525-7.864-7.864c0-2.12.842-4.045 2.215-5.48a7.765 7.765 0 015.65-2.384zm-3.097 2.922c-.15-.002-.325.042-.47.27-.144.228-.48.77-.582.92-.102.148-.204.168-.346.102-.143-.064-1.012-.468-1.928-1.19a6.685 6.685 0 01-1.39-1.623c-.144-.246-.072-.38.06-.504.12-.11.264-.288.396-.432.108-.12.144-.204.216-.348.072-.143.036-.264-.012-.348-.05-.084-.468-.996-.636-1.356-.156-.324-.312-.276-.432-.282-.11-.006-.24-.006-.372-.006-.131 0-.347.042-.522.282-.174.24-.66.636-.66 1.542 0 .906.672 1.782.768 1.902.096.12 1.32 2.016 3.204 2.82.42.18.768.288 1.032.372.432.144.828.12 1.14.072.36-.06.996-.528 1.14-1.032.143-.504.143-.924.108-1.008-.036-.084-.144-.132-.3-.216z" />
  </svg>
);

const platformDetails = {
  Facebook: {
    icon: <Facebook className="h-5 w-5 text-blue-600" />,
    isOauth: true,
    handler: getFacebookAuthUrl,
  },
  Instagram: {
    icon: <Instagram className="h-5 w-5 text-pink-500" />,
    isOauth: true,
    handler: getInstagramAuthUrl,
  },
  LinkedIn: {
    icon: <Linkedin className="h-5 w-5 text-blue-700" />,
    isOauth: true,
    handler: getLinkedInAuthUrl,
  },
  Twitter: {
    icon: <Twitter className="h-5 w-5 text-blue-400" />,
    isOauth: false,
  },
  WhatsApp: {
    icon: <WhatsAppIcon className="h-5 w-5 text-green-500" />,
    isOauth: false,
  },
};

export function AddAccountForm({
  embeddedSignupConfigId,
  oauthStatus,
}: AddAccountFormProps) {
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isPreverifiedSubmitting, setIsPreverifiedSubmitting] =
    React.useState(false);
  const [isEmbeddedSubmitting, setIsEmbeddedSubmitting] = React.useState(false);
  const [isEmbeddedProcessing, setIsEmbeddedProcessing] = React.useState(false);
  const router = useRouter();
  const { toast } = useToast();
  const embeddedSignupRedirectUri =
    "https://neupgroup.com/socials/bridge/callback.v1/auth.meta";

  const userId = "neupkishor";

  const {
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      platform: undefined,
      facebookIntents: ["posts"],
      whatsappConnectMode: "embedded",
    },
  });

  const selectedPlatform = watch("platform");
  const selectedFacebookIntents = watch("facebookIntents") || [];
  const whatsappConnectMode = watch("whatsappConnectMode") || "manual";
  const [preverifiedWabaId, setPreverifiedWabaId] = React.useState("");
  const [preverifiedPhoneNumber, setPreverifiedPhoneNumber] =
    React.useState("");
  const [preverifiedAccessToken, setPreverifiedAccessToken] =
    React.useState("");
  const [embeddedSignupWabaId, setEmbeddedSignupWabaId] = React.useState("");
  const [embeddedSignupPhoneNumberId, setEmbeddedSignupPhoneNumberId] =
    React.useState("");
  const [embeddedSignupCode, setEmbeddedSignupCode] = React.useState("");
  const [embeddedSignupState, setEmbeddedSignupState] = React.useState("");
  const [embeddedSignupBusinessId, setEmbeddedSignupBusinessId] =
    React.useState("");
  const [embeddedSignupAssetIds, setEmbeddedSignupAssetIds] = React.useState<{
    adAccountIds?: string[];
    pageIds?: string[];
    datasetIds?: string[];
    catalogIds?: string[];
    igAccountIds?: string[];
    wabaIds?: string[];
  } | null>(null);
  const embeddedSignupInFlight = React.useRef(false);
  const embeddedSignupLaunchInFlight = React.useRef(false);
  const embeddedSignupStateRef = React.useRef("");

  React.useEffect(() => {
    if (selectedPlatform !== "WhatsApp") return;

    const win = window as Window & {
      fbAsyncInit?: () => void;
      FB?: { init: (config: Record<string, unknown>) => void };
    };
    win.fbAsyncInit = function () {
      if (!win.FB) return;
      win.FB.init({
        appId: "1460023928746399",
        autoLogAppEvents: true,
        xfbml: true,
        version: "v25.0",
      });
    };
  }, [selectedPlatform]);

  React.useEffect(() => {
    if (selectedPlatform !== "WhatsApp" || whatsappConnectMode !== "embedded") {
      setEmbeddedSignupWabaId("");
      setEmbeddedSignupPhoneNumberId("");
      setEmbeddedSignupCode("");
      setEmbeddedSignupState("");
      setEmbeddedSignupBusinessId("");
      setEmbeddedSignupAssetIds(null);
      embeddedSignupStateRef.current = "";
      embeddedSignupLaunchInFlight.current = false;
      embeddedSignupInFlight.current = false;
      setIsEmbeddedSubmitting(false);
      setIsEmbeddedProcessing(false);
    }
  }, [selectedPlatform, whatsappConnectMode]);

  React.useEffect(() => {
    if (selectedPlatform !== "WhatsApp" || whatsappConnectMode !== "embedded")
      return;

    const handler = (event: MessageEvent) => {
      let isFacebookOrigin = false;
      try {
        const origin = new URL(event.origin);
        isFacebookOrigin =
          origin.protocol === "https:" &&
          (origin.hostname === "facebook.com" ||
            origin.hostname.endsWith(".facebook.com"));
      } catch {
        return;
      }
      const isAppOrigin = event.origin === window.location.origin;

      let payload: any = event.data;
      if (typeof payload === "string") {
        try {
          payload = JSON.parse(payload);
        } catch {
          return;
        }
      }

      if (!payload || typeof payload !== "object") return;

      if (payload.type === "WA_EMBEDDED_SIGNUP") {
        if (
          !isFacebookOrigin ||
          !embeddedSignupLaunchInFlight.current ||
          !embeddedSignupStateRef.current
        )
          return;
      } else if (payload.type === "OAUTH_CALLBACK_SUCCESS") {
        if (!isAppOrigin) return;
      } else {
        return;
      }

      // Handle standard WhatsApp embedded signup events
      if (payload.type === "WA_EMBEDDED_SIGNUP") {
        const eventType = payload.event;
        const data = payload.data || payload;

        if (eventType === "CANCEL") {
          const currentStep = data?.current_step;
          const errorMessage = data?.error_message;
          const errorCode = data?.error_code;
          if (errorMessage || errorCode) {
            void logWhatsAppEmbeddedSignupErrorAction({
              eventType,
              errorMessage,
              errorCode,
              currentStep,
              sessionId: data?.session_id ?? null,
              timestamp: data?.timestamp ?? null,
              businessId: data?.business_id ?? null,
              wabaId: data?.waba_id ?? null,
              phoneNumberId: data?.phone_number_id ?? null,
            });
          }
          const description = errorMessage
            ? `${errorMessage}${errorCode ? ` (code ${errorCode})` : ""}`
            : currentStep
              ? `Flow exited at ${currentStep}.`
              : "The embedded signup flow was cancelled.";

          toast({
            title: "Embedded signup cancelled",
            description,
            variant: "destructive",
          });
          embeddedSignupLaunchInFlight.current = false;
          embeddedSignupStateRef.current = "";
          setEmbeddedSignupState("");
          setIsEmbeddedProcessing(false);
          return;
        }

        if (eventType === "ERROR") {
          const errorMessage =
            data?.error_message || "Embedded signup reported an error.";
          const errorCode = data?.error_code;
          void logWhatsAppEmbeddedSignupErrorAction({
            eventType,
            errorMessage,
            errorCode,
            currentStep: data?.current_step ?? null,
            sessionId: data?.session_id ?? null,
            timestamp: data?.timestamp ?? null,
            businessId: data?.business_id ?? null,
            wabaId: data?.waba_id ?? null,
            phoneNumberId: data?.phone_number_id ?? null,
          });
          toast({
            title: "Embedded signup error",
            description: errorCode
              ? `${errorMessage} (code ${errorCode})`
              : errorMessage,
            variant: "destructive",
          });
          embeddedSignupLaunchInFlight.current = false;
          embeddedSignupStateRef.current = "";
          setEmbeddedSignupState("");
          setIsEmbeddedProcessing(false);
          return;
        }

        if (
          eventType !== "FINISH" &&
          eventType !== "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING"
        ) {
          return;
        }

        const wabaId =
          data.waba_id ||
          data.wabaId ||
          data.whatsapp_business_account_id ||
          "";
        const phoneNumberId =
          data.phone_number_id ||
          data.phoneNumberId ||
          (Array.isArray(data.phone_number_ids)
            ? data.phone_number_ids[0]
            : "") ||
          "";
        if (!phoneNumberId) {
          embeddedSignupLaunchInFlight.current = false;
          embeddedSignupStateRef.current = "";
          setEmbeddedSignupState("");
          setEmbeddedSignupCode("");
          setIsEmbeddedProcessing(false);

          toast({
            title: "WhatsApp signup incomplete",
            description:
              "Meta did not return a Phone Number ID. The account cannot be connected safely. Please try again.",
            variant: "destructive",
          });
          return;
        }

        const businessId = data.business_id || "";

        if (wabaId) setEmbeddedSignupWabaId(String(wabaId));
        if (phoneNumberId)
          setEmbeddedSignupPhoneNumberId(String(phoneNumberId));
        if (businessId) setEmbeddedSignupBusinessId(String(businessId));

        const assetIds = {
          adAccountIds: Array.isArray(data.ad_account_ids)
            ? data.ad_account_ids
            : undefined,
          pageIds: Array.isArray(data.page_ids) ? data.page_ids : undefined,
          datasetIds: Array.isArray(data.dataset_ids)
            ? data.dataset_ids
            : undefined,
          catalogIds: Array.isArray(data.catalog_ids)
            ? data.catalog_ids
            : undefined,
          igAccountIds: Array.isArray(data.ig_account_ids)
            ? data.ig_account_ids
            : undefined,
          wabaIds: Array.isArray(data.waba_ids) ? data.waba_ids : undefined,
        };
        setEmbeddedSignupAssetIds(assetIds);
      }

      // Handle generic OAuth success from our bridge page
      if (payload.type === "OAUTH_CALLBACK_SUCCESS") {
        if (payload.status === "success") {
          toast({
            title: "Authorization granted",
            description: `${payload.platform} account information was saved successfully.`,
          });
          router.push("/accounts");
        } else {
          toast({
            title: `Failed to connect ${payload.platform}`,
            description:
              payload.error ||
              "The connection was unsuccessful. Please try again.",
            variant: "destructive",
          });
        }
      }
    };

    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [selectedPlatform, toast, whatsappConnectMode]);

  const finalizeEmbeddedSignup = React.useCallback(
    async (
      code: string,
      phoneNumberId: string,
      state: string,
      wabaId?: string,
    ) => {
      if (embeddedSignupInFlight.current) return;
      if (!state) {
        toast({
          title: "Embedded signup failed",
          description: "Missing signup state. Please restart the connection.",
          variant: "destructive",
        });
        setIsEmbeddedProcessing(false);
        return;
      }
      embeddedSignupInFlight.current = true;
      setIsEmbeddedSubmitting(true);
      setIsEmbeddedProcessing(true);

      try {
        const stateResult = await validateWhatsAppEmbeddedSignupStateAction({
          state,
        });

        if (!stateResult.success) {
          throw new Error(
            stateResult.error || "Signup state validation failed.",
          );
        }

        const tokenResult = await exchangeWhatsAppAccessTokenAction({
          code,
          redirectUri: embeddedSignupRedirectUri,
        });

        if (!tokenResult.success) {
          throw new Error(
            tokenResult.error || "Failed to exchange authorization code.",
          );
        }

        const accessToken = (tokenResult.data as { access_token?: string })
          ?.access_token;
        if (!accessToken) {
          throw new Error("No access token returned from Meta.");
        }

        await connectWhatsAppAccountAction({
          phoneNumberId,
          accessToken,
          wabaId,
          embeddedSignup: true,
          businessId: embeddedSignupBusinessId || undefined,
          assets: embeddedSignupAssetIds || undefined,
        });

        toast({ title: "WhatsApp account connected successfully!" });
        router.push("/accounts");
      } catch (error: any) {
        toast({
          title: "Embedded signup failed",
          description: error?.message || "Please try again.",
          variant: "destructive",
        });
      } finally {
        embeddedSignupInFlight.current = false;
        embeddedSignupLaunchInFlight.current = false;
        embeddedSignupStateRef.current = "";
        setIsEmbeddedSubmitting(false);
        setIsEmbeddedProcessing(false);
      }
    },
    [
      embeddedSignupAssetIds,
      embeddedSignupBusinessId,
      embeddedSignupRedirectUri,
      router,
      toast,
    ],
  );

  React.useEffect(() => {
    if (whatsappConnectMode !== "embedded") return;
    if (
      !embeddedSignupCode ||
      !embeddedSignupPhoneNumberId ||
      !embeddedSignupState
    )
      return;
    void finalizeEmbeddedSignup(
      embeddedSignupCode,
      embeddedSignupPhoneNumberId,
      embeddedSignupState,
      embeddedSignupWabaId || undefined,
    );
  }, [
    embeddedSignupCode,
    embeddedSignupPhoneNumberId,
    embeddedSignupState,
    embeddedSignupWabaId,
    finalizeEmbeddedSignup,
    whatsappConnectMode,
  ]);

  const handleWhatsAppEmbeddedSignup = async () => {
    if (!embeddedSignupConfigId) {
      toast({
        title: "Embedded signup unavailable",
        description: "No embedded signup config ID is configured.",
        variant: "destructive",
      });
      return;
    }

    const win = window as Window & {
      FB?: {
        login: (
          callback: (response: any) => void,
          options: Record<string, unknown>,
        ) => void;
      };
    };
    if (!win.FB || typeof win.FB.login !== "function") {
      toast({
        title: "Embedded signup unavailable",
        description: "Facebook SDK is not ready yet. Please try again.",
        variant: "destructive",
      });
      return;
    }

    if (embeddedSignupLaunchInFlight.current) return;
    embeddedSignupLaunchInFlight.current = true;
    embeddedSignupStateRef.current = "";

    setIsEmbeddedProcessing(true);
    setEmbeddedSignupWabaId("");
    setEmbeddedSignupPhoneNumberId("");
    setEmbeddedSignupCode("");
    setEmbeddedSignupState("");
    setEmbeddedSignupBusinessId("");
    setEmbeddedSignupAssetIds(null);

    try {
      const stateResult = await createWhatsAppEmbeddedSignupStateAction();

      if (!stateResult.success) {
        throw new Error(
          stateResult.error || "Failed to initialize WhatsApp signup.",
        );
      }

      const state = (stateResult.data as { state?: unknown })?.state;
      if (typeof state !== "string" || !state) {
        throw new Error("The server did not return a valid signup state.");
      }

      embeddedSignupStateRef.current = state;
      setEmbeddedSignupState(state);

      win.FB.login(
        (response: any) => {
          if (
            !embeddedSignupLaunchInFlight.current ||
            embeddedSignupStateRef.current !== state
          ) {
            return;
          }

          const code = response?.authResponse?.code;
          if (code) {
            embeddedSignupStateRef.current = state;
            setEmbeddedSignupState(state);
            setEmbeddedSignupCode(code);
            return;
          }

          embeddedSignupLaunchInFlight.current = false;
          embeddedSignupStateRef.current = "";
          setEmbeddedSignupState("");
          setIsEmbeddedProcessing(false);
          toast({
            title: "Embedded signup cancelled",
            description: "The embedded signup flow was cancelled.",
            variant: "destructive",
          });
        },
        {
          config_id: embeddedSignupConfigId,
          response_type: "code",
          override_default_response_type: true,
          extras: { version: "v4" },
        },
      );
    } catch (error: any) {
      embeddedSignupLaunchInFlight.current = false;
      embeddedSignupStateRef.current = "";
      setEmbeddedSignupState("");
      setIsEmbeddedProcessing(false);
      toast({
        title: "Embedded signup could not start",
        description: error?.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const handlePreverifiedNumberAdd = async () => {
    setIsPreverifiedSubmitting(true);
    try {
      const result = await addPreverifiedWhatsAppNumberAction({
        businessAccountId: preverifiedWabaId.trim(),
        phoneNumber: preverifiedPhoneNumber.trim(),
        accessToken: preverifiedAccessToken.trim() || undefined,
      });

      if (!result.success) {
        throw new Error(result.error || "Failed to add preverified number.");
      }

      toast({ title: "Phone number added to WhatsApp Business Account." });
    } catch (error: any) {
      toast({
        title: "Failed to add preverified number",
        description:
          error?.message || "Please verify the inputs and try again.",
        variant: "destructive",
      });
    } finally {
      setIsPreverifiedSubmitting(false);
    }
  };

  const handleOAuthConnect = async () => {
    if (!selectedPlatform) return;
    const platform = platformDetails[selectedPlatform];
    if (
      !platform ||
      !platform.isOauth ||
      !("handler" in platform) ||
      !platform.handler
    )
      return;

    setIsSubmitting(true);
    try {
      const authUrl =
        selectedPlatform === "Facebook"
          ? await getFacebookAuthUrl(selectedFacebookIntents)
          : selectedPlatform === "Instagram"
            ? await getInstagramAuthUrl()
            : await getLinkedInAuthUrl(userId);

      window.location.assign(authUrl);
      setIsSubmitting(false);
    } catch (error) {
      console.error(`Error getting ${selectedPlatform} auth URL: `, error);
      toast({
        title: `Could not connect to ${selectedPlatform}`,
        description: "An unexpected error occurred. Please try again.",
        variant: "destructive",
      });
      setIsSubmitting(false);
    }
  };

  const onSubmit = async (data: FormValues) => {
    setIsSubmitting(true);
    try {
      if (data.platform === "WhatsApp") {
        if (data.whatsappConnectMode === "embedded") {
          handleWhatsAppEmbeddedSignup();
          setIsSubmitting(false);
          return;
        }

        await connectWhatsAppAccountAction({
          phoneNumberId: data.phoneNumberId!,
          accessToken: data.accessToken!,
        });

        toast({ title: "WhatsApp account connected successfully!" });
        router.push("/accounts");
      } else if (data.platform === "Twitter") {
        await createConnectedAccountAction({
          platform: data.platform,
          username: data.username,
          name: data.username,
          status: "Active",
        });
        toast({ title: `${data.platform} account connected successfully!` });
        router.push("/accounts");
      }
    } catch (error: any) {
      console.error(`Error connecting ${data.platform}: `, error);
      toast({
        title: `Failed to connect ${data.platform}`,
        description: error.message || "An unexpected error occurred.",
        variant: "destructive",
      });
      setIsSubmitting(false);
    }
  };

  const isOauthFlow =
    selectedPlatform && platformDetails[selectedPlatform]?.isOauth;
  const isWhatsAppFlow = selectedPlatform === "WhatsApp";
  const isLegacyFlow = selectedPlatform === "Twitter";
  const oauthDescription =
    selectedPlatform === "Instagram"
      ? "You will be redirected to Instagram Login for professional accounts. Meta can also show a Facebook sign-in option there if the Instagram account is linked."
      : selectedPlatform === "Facebook"
        ? "You will be redirected to Facebook Login to authorize your Pages."
        : `You will be redirected to ${selectedPlatform} to authorize the connection.`;
  const isEmbeddedFlowActive =
    isWhatsAppFlow && whatsappConnectMode === "embedded";
  const isFormLocked = isEmbeddedFlowActive && isEmbeddedProcessing;

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {oauthStatus && (
        <Card
          className={
            oauthStatus.success
              ? "border-green-500/50"
              : "border-destructive/50"
          }
        >
          <CardContent className="pt-6">
            <p className="font-medium">
              {oauthStatus.success
                ? "Authorization granted"
                : "Authorization could not be completed"}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {oauthStatus.message}
            </p>
          </CardContent>
        </Card>
      )}
      {isWhatsAppFlow && (
        <>
          <div id="fb-root" />
          <Script
            id="facebook-jssdk"
            strategy="afterInteractive"
            src="https://connect.facebook.net/en_US/sdk.js"
            async
            defer
            crossOrigin="anonymous"
          />
        </>
      )}

      <div className="flex items-center gap-4">
        <Button asChild type="outlined" size="icon">
          <Link href="/accounts">
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-3xl font-bold">Connect a New Account</h1>
          <p className="text-muted-foreground">
            Select a platform to get started.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Account Details</CardTitle>
          <CardDescription>
            {isOauthFlow
              ? "You will be securely redirected to authorize your account."
              : "Please provide the necessary credentials for connection."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="space-y-6"
            autoComplete="off"
          >
            <div className="space-y-2">
              <Label htmlFor="platform">Platform</Label>
              <Controller
                name="platform"
                control={control}
                render={({ field }) => (
                  <Select
                    onValueChange={field.onChange}
                    defaultValue={field.value}
                    disabled={isFormLocked}
                  >
                    <SelectTrigger id="platform">
                      <SelectValue placeholder="Select a platform..." />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(platformDetails).map(
                        ([name, { icon }]) => (
                          <SelectItem key={name} value={name}>
                            <div className="flex items-center gap-2">
                              {icon} {name}
                            </div>
                          </SelectItem>
                        ),
                      )}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.platform && (
                <p className="text-sm text-destructive">
                  {errors.platform.message}
                </p>
              )}
            </div>

            {selectedPlatform && (
              <>
                {isOauthFlow && (
                  <div className="space-y-4 text-center p-4 border-dashed border-2 rounded-lg">
                    {selectedPlatform === "Facebook" && (
                      <div className="space-y-3 text-left">
                        <div>
                          <h3 className="font-medium">
                            What do you want to access?
                          </h3>
                          <p className="text-sm text-muted-foreground">
                            We request only the Facebook permissions needed for
                            your selected intention.
                          </p>
                        </div>
                        <div className="space-y-2 rounded-md border p-3">
                          <div className="flex items-center gap-2">
                            <Checkbox
                              id="fb-intent-messages"
                              checked={selectedFacebookIntents.includes(
                                "messages",
                              )}
                              onCheckedChange={(checked) => {
                                const current = new Set(
                                  selectedFacebookIntents,
                                );
                                if (checked) {
                                  current.add("messages");
                                } else {
                                  current.delete("messages");
                                }
                                setValue(
                                  "facebookIntents",
                                  Array.from(current),
                                  { shouldValidate: true },
                                );
                              }}
                            />
                            <Label
                              htmlFor="fb-intent-messages"
                              className="cursor-pointer"
                            >
                              Messages
                            </Label>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Read page conversations and messages.
                          </p>
                          <div className="flex items-center gap-2 pt-1">
                            <Checkbox
                              id="fb-intent-posts"
                              checked={selectedFacebookIntents.includes(
                                "posts",
                              )}
                              onCheckedChange={(checked) => {
                                const current = new Set(
                                  selectedFacebookIntents,
                                );
                                if (checked) {
                                  current.add("posts");
                                } else {
                                  current.delete("posts");
                                }
                                setValue(
                                  "facebookIntents",
                                  Array.from(current),
                                  { shouldValidate: true },
                                );
                              }}
                            />
                            <Label
                              htmlFor="fb-intent-posts"
                              className="cursor-pointer"
                            >
                              Posts
                            </Label>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Read posts and post comments.
                          </p>
                        </div>
                        {errors.facebookIntents && (
                          <p className="text-sm text-destructive">
                            {errors.facebookIntents.message}
                          </p>
                        )}
                      </div>
                    )}
                    {selectedPlatform === "Instagram" && (
                      <div className="rounded-md border bg-muted/40 p-3 text-left">
                        <p className="text-sm font-medium">Instagram Login</p>
                        <p className="text-sm text-muted-foreground">
                          This flow is for Instagram professional accounts and
                          requests business access for profile basics,
                          publishing, comments, and messages.
                        </p>
                        <p className="text-sm text-muted-foreground">
                          If the account is connected to Facebook, Meta can let
                          the user continue with Facebook directly from the
                          Instagram login screen.
                        </p>
                      </div>
                    )}
                    <p className="text-muted-foreground mb-1">
                      {oauthDescription}
                    </p>
                    <Button
                      onClick={handleOAuthConnect}
                      disabled={isSubmitting}
                      htmlType="button"
                    >
                      {isSubmitting && (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      )}
                      Continue to{" "}
                      {selectedPlatform === "Instagram"
                        ? "Instagram Login"
                        : selectedPlatform}
                    </Button>
                  </div>
                )}

                {isWhatsAppFlow && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <Label htmlFor="whatsappConnectMode">
                        Connection Method
                      </Label>
                      <Controller
                        name="whatsappConnectMode"
                        control={control}
                        render={({ field }) => (
                          <Select
                            onValueChange={field.onChange}
                            defaultValue={field.value ?? "manual"}
                            disabled={isFormLocked}
                          >
                            <SelectTrigger id="whatsappConnectMode">
                              <SelectValue placeholder="Select connection method..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="manual">
                                Manual (Phone Number ID + Access Token)
                              </SelectItem>
                              <SelectItem value="embedded">
                                Embedded Signup (Meta)
                              </SelectItem>
                              <SelectItem value="preverified">
                                Preverified Number Addition
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        )}
                      />
                    </div>

                    {whatsappConnectMode === "preverified" && (
                      <div className="space-y-3 rounded-md border p-4">
                        <div className="space-y-1">
                          <p className="text-sm font-medium">
                            Preverified Number Addition
                          </p>
                          <p className="text-sm text-muted-foreground">
                            Add a preverified phone number to an existing
                            WhatsApp Business Account. The server will use the
                            system user token unless you provide a token below.
                          </p>
                        </div>
                        <div className="grid gap-3 md:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="preverifiedWabaId">
                              WhatsApp Business Account ID
                            </Label>
                            <Input
                              id="preverifiedWabaId"
                              value={preverifiedWabaId}
                              onChange={(event) =>
                                setPreverifiedWabaId(event.target.value)
                              }
                              placeholder="571433372435331"
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="preverifiedPhoneNumber">
                              Phone Number
                            </Label>
                            <Input
                              id="preverifiedPhoneNumber"
                              value={preverifiedPhoneNumber}
                              onChange={(event) =>
                                setPreverifiedPhoneNumber(event.target.value)
                              }
                              placeholder="9779840710507"
                            />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="preverifiedAccessToken">
                            Access Token (optional)
                          </Label>
                          <Input
                            id="preverifiedAccessToken"
                            type="password"
                            value={preverifiedAccessToken}
                            onChange={(event) =>
                              setPreverifiedAccessToken(event.target.value)
                            }
                            placeholder="Use system user token from server if empty"
                            autoComplete="new-password"
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            htmlType="button"
                            variant="secondary"
                            onClick={handlePreverifiedNumberAdd}
                            disabled={isPreverifiedSubmitting}
                          >
                            {isPreverifiedSubmitting && (
                              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            )}
                            Add Preverified Number
                          </Button>
                        </div>
                      </div>
                    )}

                    {whatsappConnectMode === "embedded" && (
                      <div className="space-y-3 rounded-md border p-4">
                        {isEmbeddedProcessing && (
                          <div className="flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Processing embedded signup response...
                          </div>
                        )}
                        <Button
                          htmlType="button"
                          onClick={handleWhatsAppEmbeddedSignup}
                          disabled={isEmbeddedSubmitting}
                        >
                          {isEmbeddedSubmitting && (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          )}
                          Continue with Embedded Signup
                        </Button>
                      </div>
                    )}

                    {whatsappConnectMode === "manual" && (
                      <>
                        <div className="space-y-2">
                          <Label htmlFor="phoneNumberId">Phone Number ID</Label>
                          <Controller
                            name="phoneNumberId"
                            control={control}
                            render={({ field }) => (
                              <Input
                                id="phoneNumberId"
                                {...field}
                                placeholder="From Meta Developer Dashboard"
                              />
                            )}
                          />
                          {errors.phoneNumberId && (
                            <p className="text-sm text-destructive">
                              {errors.phoneNumberId.message}
                            </p>
                          )}
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="accessToken">Access Token</Label>
                          <Controller
                            name="accessToken"
                            control={control}
                            render={({ field }) => (
                              <Input
                                id="accessToken"
                                type="password"
                                {...field}
                                placeholder="Permanent API Access Token"
                              />
                            )}
                          />
                          {errors.accessToken && (
                            <p className="text-sm text-destructive">
                              {errors.accessToken.message}
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )}

                {isLegacyFlow && (
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <Label htmlFor="username">Username or Email</Label>
                      <Controller
                        name="username"
                        control={control}
                        render={({ field }) => (
                          <Input
                            id="username"
                            {...field}
                            placeholder="e.g., @yourhandle"
                            autoComplete="off"
                          />
                        )}
                      />
                      {errors.username && (
                        <p className="text-sm text-destructive">
                          {errors.username.message}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="password">Password</Label>
                      <Controller
                        name="password"
                        control={control}
                        render={({ field }) => (
                          <Input
                            id="password"
                            type="password"
                            {...field}
                            placeholder="••••••••"
                            autoComplete="new-password"
                          />
                        )}
                      />
                      {errors.password && (
                        <p className="text-sm text-destructive">
                          {errors.password.message}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {(isLegacyFlow ||
                  (isWhatsAppFlow && whatsappConnectMode === "manual")) && (
                  <div className="flex justify-end pt-4">
                    <Button
                      htmlType="submit"
                      disabled={
                        isSubmitting ||
                        (isWhatsAppFlow && whatsappConnectMode === "embedded")
                      }
                    >
                      {isSubmitting && (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      )}
                      Connect {selectedPlatform}
                    </Button>
                  </div>
                )}
              </>
            )}
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
