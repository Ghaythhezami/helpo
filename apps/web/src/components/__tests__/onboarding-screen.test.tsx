import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OnboardingScreen } from "@/components/teacher/onboarding-screen";
import { mockFetch, renderWithProviders } from "@/test/utils";

const replace = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: replace, replace, refresh: jest.fn() }),
  usePathname: () => "/app/welcome",
  useSearchParams: () => new URLSearchParams(""),
}));
jest.setTimeout(30000);

const me = { id: "u1", name: "A", email: "a@b.c", school: null, onboarded: true };

beforeEach(() => replace.mockReset());

describe("OnboardingScreen", () => {
  it("toggles subject and grade chips with aria-pressed, in labelled groups", async () => {
    renderWithProviders(<OnboardingScreen />, { scope: "teacher" });
    expect(screen.getByRole("group", { name: "What do you teach?" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Which grades?" })).toBeInTheDocument();
    const science = screen.getByRole("button", { name: "Science" });
    expect(science).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(science);
    expect(science).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(science);
    expect(science).toHaveAttribute("aria-pressed", "false");
    const g7 = screen.getByRole("button", { name: "Grade 7" });
    await userEvent.click(g7);
    expect(g7).toHaveAttribute("aria-pressed", "true");
  });

  it("submits the chosen profile and goes to Create", async () => {
    const { calls } = mockFetch({ "PUT /me/onboarding": () => ({ body: me }) });
    renderWithProviders(<OnboardingScreen />, { scope: "teacher" });
    await userEvent.click(screen.getByRole("button", { name: "Science" }));
    await userEvent.click(screen.getByRole("button", { name: "Grade 8" }));
    await userEvent.click(screen.getByRole("button", { name: "Grade 7" }));
    await userEvent.type(screen.getByLabelText("Add your own subject"), "Robotics{Enter}");
    expect(screen.getByRole("button", { name: "Robotics" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(screen.getByLabelText("Classes you teach"), "4");
    await userEvent.type(screen.getByLabelText("Students in total"), "120");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app"));
    expect(calls.find((c) => c.path === "/me/onboarding")?.body).toEqual({ subjects: ["Science", "Robotics"], gradesTaught: [7, 8], classesTaught: 4, studentsTaught: 120 });
  });

  it("Skip for now saves an empty profile and goes to Create", async () => {
    const { calls } = mockFetch({ "PUT /me/onboarding": () => ({ body: me }) });
    renderWithProviders(<OnboardingScreen />, { scope: "teacher" });
    await userEvent.click(screen.getByRole("button", { name: "Skip for now" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/app"));
    expect(calls.find((c) => c.path === "/me/onboarding")?.body).toEqual({});
  });

  it("shows the error and stays on the page when saving fails", async () => {
    mockFetch({ "PUT /me/onboarding": () => ({ status: 500, body: { title: "Server error", status: 500 } }) });
    renderWithProviders(<OnboardingScreen />, { scope: "teacher" });
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("renders in Arabic", () => {
    renderWithProviders(<OnboardingScreen />, { scope: "teacher", locale: "ar" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("حدّثنا عن تدريسك");
  });
});
