with Ada.Text_IO;
with Profile_Training;
with Filters;
with Interfaces.C;
with System;

package body Security is
    package C renames Interfaces.C;
    use type C.long, C.int, Interfaces.Unsigned_64;
    subtype Mask is Interfaces.Unsigned_64;

    --  Linux x86-64 and AArch64. Only the stable prefix of landlock_ruleset_attr is needed.
    Create_Ruleset   : constant := 444;
    Restrict_Self    : constant := 446;
    Set_No_New_Privs : constant := 38;
    type Rights is record
        Files, Network : Mask;
    end record
    with Convention => C;

    function Create
        (Number : C.long; Rules : access constant Rights; Size, Flags : C.unsigned_long)
         return C.long
    with Import, Convention => C_Variadic_1, External_Name => "syscall", Global => null;

    function Restrict (Number, FD, Flags : C.long) return C.long
    with Import, Convention => C_Variadic_1, External_Name => "syscall", Global => null;

    function Control (Option : C.int; A, B, D, E : C.long) return C.int
    with Import, Convention => C_Variadic_1, External_Name => "prctl", Global => null;

    function Close (FD : C.int) return C.int
    with Import, Convention => C, External_Name => "close", Global => null;

    function Policy (ABI : Integer; Write_Profiles : Boolean) return Rights
    with
        Post =>
            (Policy'Result.Files = 0) = Write_Profiles
            and then (Policy'Result.Network = 0) = (ABI < 4)
    is
        Rules : Rights := (others => 0);
    begin
        --  No path or port exceptions. Only the PGO training build writes files.
        if not Write_Profiles then
            Rules.Files := 2**13 - 1;
            if ABI >= 2 then
                --  REFER
                Rules.Files := Rules.Files or 2**13;
            end if;
            if ABI >= 3 then
                --  TRUNCATE
                Rules.Files := Rules.Files or 2**14;
            end if;
            if ABI >= 5 then
                --  IOCTL_DEV
                Rules.Files := Rules.Files or 2**15;
            end if;
            if ABI >= 9 then
                --  RESOLVE_UNIX
                Rules.Files := Rules.Files or 2**16;
            end if;
        end if;
        if ABI >= 4 then
            --  TCP bind and connect
            Rules.Network := 3;
        end if;
        if ABI >= 10 then
            --  Also UDP bind and connect/send
            Rules.Network := 15;
        end if;
        return Rules;
    end Policy;

    procedure Install (ABI : Integer; Result : out Integer) with Post => Result in -1 | 1 is
        Rules   : aliased constant Rights := Policy (ABI, Profile_Training);
        Pointer : constant access constant Rights := Rules'Access;
        Size    : constant C.unsigned_long := (if ABI >= 4 then 16 else 8);
        FD      : C.long;
        Ignored : C.int;
        pragma Unreferenced (Ignored);
    begin
        Result := -1;
        if ABI < 1 or else Rules = (0, 0) then
            return;
        end if;
        FD := Create (Create_Ruleset, Pointer, Size, 0);
        if FD in 0 .. C.long (C.int'Last) then
            if Control (Set_No_New_Privs, 1, 0, 0, 0) = 0
                and then Restrict (Restrict_Self, FD, 0) = 0
            then
                Result := 1;
            end if;
            Ignored := Close (C.int (FD));
        end if;
    end Install;

    procedure Apply (Result : out Status) is
        Version : constant C.long := Create (Create_Ruleset, null, 0, 1);
    begin
        Result.ABI := (if Version in 1 .. C.long (Integer'Last) then Integer (Version) else -1);
        Install (Result.ABI, Result.Landlock);
        Filters.Install (Result.Seccomp);
    end Apply;

    procedure Report (Result : Status) is
        use type System.Address;
        function Environment (Name : String) return System.Address
        with Import, Convention => C, External_Name => "getenv", Global => null;
        function Compare (Value : System.Address; Expected : String) return C.int
        with Import, Convention => C, External_Name => "strcmp", Global => null;
        function Print (FD : C.int; Format : String; ABI, Landlock, Seccomp : C.int) return C.int
        with
            Import,
            Convention    => C_Variadic_2,
            External_Name => "dprintf",
            Side_Effects,
            Always_Terminates,
            Global        => (In_Out => Ada.Text_IO.File_System);
        Value   : constant System.Address :=
            Environment ("TEMPLATE_SECURITY_DIAGNOSTICS" & ASCII.NUL);
        Ignored : C.int;
        pragma Unreferenced (Ignored);
    begin
        if Value /= System.Null_Address and then Compare (Value, "1" & ASCII.NUL) = 0 then
            Ignored :=
                Print
                    (2,
                     "security: landlock_abi=%d landlock=%d seccomp=%d" & ASCII.LF & ASCII.NUL,
                     C.int (Result.ABI),
                     C.int (Result.Landlock),
                     C.int (Result.Seccomp));
        end if;
    end Report;
end Security;
